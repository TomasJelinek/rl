import type { Character } from '../agent/character.ts';
import { activityId } from '../mind/concepts.ts';
import { objectRef, person, roomRef, thing, voiceRef, type Clause, type Ref, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';

/**
 * The sentence sampler (docs/implementation.md, step 5): one of every kind of
 * thing the family can think to say, for every pair of them, so that the
 * grammar can be checked and the voices read side by side.
 */
export interface Sample {
  speaker: Character;
  listener: Character | null;
  thoughts: Thought[];
  /** What was last talked about, if the sentence leans on it. */
  it?: Ref;
  /** What the speaker is standing at. */
  here?: Ref;
}

/** Every kind of thought, for every speaker and listener. A few hundred in all. */
export function sampleThoughts(sim: Sim): Sample[] {
  const samples: Sample[] = [];
  const find = (type: string): Ref => {
    const object = sim.world.objects.find((o) => o.type.id === type);
    if (!object) throw new Error(`The sampler needs a ${type}`);
    return objectRef(type, object.index);
  };
  const fridge = find('fridge');
  const tv = find('tv');
  const toilet = find('toilet');
  const vase = find('vase');
  const bathroom = roomRef('bathroom');
  const bath = thing(activityId('bathtub', 'bath'));
  const watch = thing(activityId('tv', 'watch'));
  const play = thing(activityId('game_console', 'play'));
  const snack = thing(activityId('fridge', 'snack'));
  const needs = ['hunger', 'thirst', 'bladder', 'energy', 'hygiene', 'fun', 'social'];
  const traits = ['messy', 'lazy', 'mean', 'silly', 'slow', 'kind', 'handy', 'clever', 'brave', 'funny'];
  const events = ['prank', 'hug', 'row', 'comfort', 'walked-in'];

  sim.characters.forEach((s, si) => {
    sim.characters.forEach((l, li) => {
      if (s === l) return;
      const n = si * 4 + li;
      const I = person(s.id);
      const you = person(l.id);
      const third = person(sim.characters.find((c) => c !== s && c !== l)!.id);
      const say: Clause = { subject: I, verb: 'say' };
      const feel = (what: string, amount: number): Clause => ({ subject: I, verb: 'feel', object: thing(what), amount });
      const need = needs[n % needs.length]!;
      const amount = 35 + ((n * 17) % 60);
      const add = (thoughts: Thought[], more: { it?: Ref; here?: Ref; alone?: boolean } = {}): void => {
        const sample: Sample = { speaker: s, listener: more.alone ? null : l, thoughts };
        if (more.it) sample.it = more.it;
        if (more.here) sample.here = more.here;
        samples.push(sample);
      };
      const short = (act: Thought['act'], kind: string): void => add([{ act, kind, content: say }]);

      // Greetings and goodbyes.
      add([{ act: 'Greet', kind: ['morning', 'day', 'evening', 'night'][n % 4]!, tone: 'warm', content: { subject: I, verb: 'greet', object: you } }]);
      add([{ act: 'Greet', kind: 'day', tone: 'cold', content: { subject: I, verb: 'greet', object: you } }]);
      add([{ act: 'Farewell', content: { subject: I, verb: 'leave' } }]);
      add([{ act: 'Farewell', kind: 'storm', tone: 'angry', content: { subject: I, verb: 'leave' } }]);

      // News of the house, and how they know.
      add([{ act: 'Inform', content: { subject: tv, verb: 'be', object: thing('broken') } }]);
      add([{ act: 'Inform', content: { subject: toilet, verb: 'be', object: thing('working') } }]);
      add([{ act: 'Inform', tone: 'sad', content: { subject: fridge, verb: 'be', object: thing('empty') } }]);
      add([{ act: 'Inform', tone: 'excited', content: { subject: fridge, verb: 'hold', object: thing('cake') } }]);
      add([{ act: 'Inform', content: { subject: fridge, verb: 'hold', object: thing('cake') }, report: { by: voiceRef(), verb: 'say' } }]);
      add([{ act: 'Inform', content: { subject: tv, verb: 'be', object: thing('broken') }, report: { by: third, verb: 'say' } }]);
      add([{ act: 'Inform', content: { subject: I, verb: 'do', object: thing('homework'), time: 'perfect' } }]);
      add([{ act: 'Inform', kind: 'answer', content: feel('gladness', amount) }]);
      add([{ act: 'Inform', kind: 'answer', tone: 'sad', content: feel(need, amount) }]);
      add([{ act: 'Inform', tone: 'excited', content: { subject: I, verb: 'do', object: thing('vp:beat the final boss'), mode: 'wants' } }]);
      add([{ act: 'Inform', content: { subject: I, verb: 'love', object: thing('food:cake') } }]);
      add([{ act: 'Inform', content: { subject: I, verb: 'do', object: watch, time: 'now' } }]);
      add([{ act: 'Inform', content: { subject: thing('it'), verb: 'be', object: thing('late') } }]);
      add([{ act: 'Inform', tone: 'irritated', content: { subject: third, verb: events[n % events.length]!, object: I, time: 'past' } }]);
      add([{ act: 'Inform', kind: 'define', content: { subject: thing('word:exhausted'), verb: 'mean', object: thing('word:exhausted') } }]);
      add([{ act: 'Inform', kind: 'because', content: { subject: you, verb: 'do', object: thing('homework'), mode: 'must', how: ['first'] }, reason: { subject: you, verb: 'do', object: thing('homework'), mode: 'must', how: ['first'] } }]);
      short('Inform', 'said-so');
      add([{ act: 'Inform', kind: 'catch', content: say }], { alone: true });

      // Questions.
      for (const kind of ['how', 'wrong', 'doing', 'why', 'your-turn']) add([{ act: 'Ask', kind, content: { subject: you, verb: 'feel', object: thing('gladness') } }]);
      add([{ act: 'Ask', kind: 'word', content: { subject: thing('word:knackered'), verb: 'mean', object: thing('word:knackered') } }]);
      add([{ act: 'Ask', kind: 'is', content: { subject: tv, verb: 'be', object: thing('broken') } }]);
      add([{ act: 'Ask', kind: 'is', content: { subject: fridge, verb: 'hold', object: thing('food') } }]);

      // Things to do, and leave to do them.
      add([{ act: 'Propose', kind: 'together', tone: 'warm', content: { subject: I, verb: 'do', object: n % 2 ? watch : play } }]);
      add([{ act: 'Propose', kind: 'advise', tone: 'warm', content: { subject: you, verb: 'do', object: snack } }]);
      add([{ act: 'Propose', kind: 'counter', content: { subject: I, verb: 'do', object: n % 2 ? play : watch } }]);
      add([{ act: 'Request', kind: 'permission', content: { subject: I, verb: 'do', object: play, mode: 'can' } }]);
      add([{ act: 'Request', kind: 'favour', content: { subject: you, verb: 'repair', object: tv, mode: 'can' } }]);
      add([{ act: 'Request', kind: 'hurry', tone: 'irritated', content: { subject: you, verb: 'hurry' } }]);
      add([{ act: 'Request', kind: 'stop', tone: 'angry', content: { subject: you, verb: 'stop' } }]);
      add(
        [
          { act: 'Offer', link: 'if', content: { subject: I, verb: 'do', object: thing('homework'), time: 'future', how: ['later'] }, reason: { subject: I, verb: 'play', how: ['for-an-hour'] } },
          { act: 'Promise', content: { subject: I, verb: 'promise' } },
        ],
        { it: thing('homework') },
      );
      add([{ act: 'Promise', kind: 'will', content: { subject: I, verb: 'repair', object: tv, time: 'future' } }]);
      add([{ act: 'Threaten', content: { subject: you, verb: 'stop' } }]);
      add([{ act: 'Threaten', content: { subject: you, verb: 'do', object: thing('homework') }, reason: { subject: I, verb: 'tell', object: third, time: 'future' } }]);

      // Complaints, with and without their cause.
      add([{ act: 'Complain', tone: 'irritated', content: feel(need, amount) }]);
      add([{ act: 'Complain', tone: 'sad', content: feel('hunger', amount), reason: { subject: fridge, verb: 'be', object: thing('empty') } }]);
      add([{ act: 'Complain', tone: 'irritated', content: feel('stress', amount) }], { alone: true });
      add([{ act: 'Complain', tone: 'irritated', content: { subject: tv, verb: 'be', object: thing('broken') } }], { alone: true });
      add([{ act: 'Complain', tone: 'angry', content: { subject: you, verb: 'be', object: thing(traits[n % 5]!), amount: 80 } }]);
      add([{ act: 'Complain', kind: 'unfair', tone: 'irritated', content: { subject: thing('this'), verb: 'be', object: thing('unfair'), amount: 75 } }]);
      add([{ act: 'Complain', kind: 'enough', tone: 'angry', content: feel('stress', 100) }]);
      add([{ act: 'Complain', kind: 'fed-up', tone: 'angry', content: feel('stress', 100) }]);
      add(
        [
          { act: 'Complain', tone: 'sad', content: { subject: fridge, verb: 'hold', object: thing('cake'), mode: 'is-not' } },
          { act: 'Accuse', tone: 'angry', content: { subject: voiceRef(), verb: 'lie', time: 'past' } },
        ],
        { here: fridge, alone: true },
      );
      add([{ act: 'Complain', tone: 'afraid', content: feel('fear', 80) }], { alone: true });

      // Kind words and hard ones.
      add([{ act: 'Praise', tone: 'warm', content: { subject: you, verb: 'be', object: thing(traits[5 + (n % 5)]!), amount: 70 } }]);
      add([{ act: 'Praise', kind: 'cheer', tone: 'warm', content: { subject: you, verb: 'do' } }]);
      add([{ act: 'Thank', tone: 'warm', content: { subject: I, verb: 'thank', object: you } }]);
      add([{ act: 'Thank', tone: 'warm', content: { subject: I, verb: 'thank', object: you }, reason: { subject: you, verb: 'comfort', object: I, time: 'past' } }]);
      add([{ act: 'Apologise', tone: 'ashamed', content: { subject: I, verb: 'apologise-to', object: you } }]);
      add([{ act: 'Apologise', tone: 'ashamed', content: { subject: I, verb: 'apologise-to', object: you }, reason: { subject: I, verb: 'prank', object: you, time: 'past' } }]);
      add([{ act: 'Accuse', tone: 'angry', content: { subject: you, verb: events[(n + 1) % 3]!, object: I, time: 'past' } }]);
      add([{ act: 'Accuse', tone: 'cold', content: { subject: you, verb: 'broke-promise', object: I, time: 'past' } }]);
      add([{ act: 'Accuse', kind: 'admit', tone: 'angry', content: { subject: you, verb: 'break', object: tv, time: 'past' } }]);
      add([{ act: 'Deny', content: { subject: I, verb: 'break', object: tv, time: 'past', mode: 'is-not' } }]);
      add([{ act: 'Confess', tone: 'ashamed', content: { subject: I, verb: 'break', object: tv, time: 'past' } }]);
      add([{ act: 'Tease', tone: 'playful', content: { subject: you, verb: 'be', object: thing(traits[n % 5]!), amount: 70 } }]);
      add([{ act: 'Comfort', tone: 'warm', content: { subject: I, verb: 'comfort', object: you } }]);
      add([{ act: 'Remind', content: { subject: you, verb: 'promise', time: 'past', how: ['last-week', 'too'] } }]);

      // Answers.
      for (const kind of ['accept', 'know', 'me-too', 'yield', 'oh-no', 'good', 'laugh', 'forgive', 'nothing']) short('Agree', kind);
      add([{ act: 'Agree', content: say }]);
      add([{ act: 'Agree', kind: 'me-too', content: feel(need, amount) }]);
      for (const kind of ['doubt', 'dismiss', 'unforgive', 'offence', 'groan', 'not-true']) short('Disagree', kind);
      add([{ act: 'Disagree', content: { subject: fridge, verb: 'be', object: thing('empty') }, report: { by: I, verb: 'see' } }], { it: fridge });
      add([{ act: 'Disagree', kind: 'insist', tone: 'excited', content: { subject: fridge, verb: 'hold', object: thing('cake') }, report: { by: voiceRef(), verb: 'say' } }], { it: fridge });
      add([{ act: 'Disagree', kind: 'insist', content: { subject: tv, verb: 'be', object: thing('broken') }, report: { by: I, verb: 'see' } }]);
      add([{ act: 'Disagree', content: { subject: I, verb: 'hate', object: thing('food:cake') } }]);
      add([{ act: 'Refuse', content: { subject: I, verb: 'allow' }, reason: { subject: you, verb: 'do', object: thing('homework'), time: 'perfect', mode: 'is-not' } }]);
      add([{ act: 'Refuse', content: { subject: I, verb: 'do', object: watch, mode: 'is-not' }, reason: feel('energy', amount) }]);
      add([{ act: 'Refuse', content: { subject: I, verb: 'do', object: watch, mode: 'is-not' } }]);
      add([{ act: 'Refuse', kind: 'first', content: { subject: you, verb: 'do', object: thing('homework'), mode: 'must', how: ['first'] } }]);

      // Truth and lies: asking around, owning up, blaming, telling tales (section 8.5).
      const deeds: Clause[] = [
        { subject: you, verb: 'break', object: vase, time: 'past' },
        { subject: you, verb: 'flood', object: bathroom, time: 'past' },
        { subject: you, verb: 'eat', object: thing('the:cake'), time: 'past' },
      ];
      const deed = deeds[n % deeds.length]!;
      add([{ act: 'Ask', kind: 'who', content: { ...deed, subject: thing('who') } }]);
      add([{ act: 'Ask', kind: 'who', tone: 'irritated', content: { ...deed, subject: thing('who') } }]);
      add([{ act: 'Accuse', tone: 'angry', content: deed }]);
      add([{ act: 'Confess', kind: 'own-up', tone: 'ashamed', content: { ...deed, subject: I } }]);
      add([{ act: 'Deny', kind: 'blame', content: say, reason: { ...deed, subject: third } }]);
      add([{ act: 'Inform', content: { subject: third, verb: 'be-in', object: bathroom, time: 'past' } }]);
      add([{ act: 'Inform', kind: 'gossip', tone: 'excited', content: { ...deed, subject: third } }]);
      add([{ act: 'Inform', kind: 'gossip', content: { subject: third, verb: 'flood', object: thing('the:whole-house'), time: 'past' } }]);
      add([{ act: 'Inform', kind: 'gossip', tone: 'irritated', content: { ...deeds[0]!, subject: third, how: ['on-purpose'] } }]);
      add([{ act: 'Threaten', tone: 'playful', content: { subject: you, verb: 'clean', object: toilet }, reason: { subject: I, verb: 'tell', object: third, time: 'future' } }]);
      add([{ act: 'Remind', kind: 'scold', tone: 'irritated', content: { subject: you, verb: 'do' } }]);
      for (const kind of ['i-see', 'give-in']) short('Agree', kind);
      short('Disagree', 'not-believe');

      // To the Voice: grumbling at an order, and asking it for help (sections 9.3 and 9.8).
      short('Disagree', 'have-to');
      add([{ act: 'Disagree', kind: 'have-to', tone: 'irritated', content: say }]);
      add([{ act: 'Ask', kind: 'voice-who', tone: 'irritated', content: { ...deed, subject: thing('who') } }]);
      add([{ act: 'Ask', kind: 'voice-where', tone: 'irritated', content: { subject: I, verb: 'find', object: find(['guitar', 'toys', 'game_console'][n % 3]!), mode: 'cannot' } }]);
      add([{ act: 'Ask', kind: 'voice-torn', content: { subject: I, verb: 'tell', object: third }, reason: { ...deed, subject: you } }]);

      // Things lost and taken, and people locked out (sections 6.2, 10.2 and 13.4).
      const things = sim.items.filter((i) => i.owner === null || i.owner === s.id || i.owner === l.id || i.owner === (third.kind === 'person' ? third.id : -1));
      const item: Ref | null = things.length > 0 ? { kind: 'item', id: things[n % things.length]!.id } : null;
      if (item) {
        const lost: Clause = { subject: I, verb: 'find', object: item, mode: 'cannot' };
        add([{ act: 'Ask', kind: 'where-item', content: lost }]);
        add([{ act: 'Complain', kind: 'lost', tone: 'irritated', content: lost }], { alone: true });
        add([{ act: 'Ask', kind: 'voice-where', tone: 'irritated', content: lost }], { alone: true });
        add([{ act: 'Inform', content: { subject: third, verb: 'have', object: item } }]);
        add([{ act: 'Inform', content: { subject: item, verb: 'be-in', object: find('sideboard') } }]);
        add([{ act: 'Inform', content: { subject: I, verb: 'find', object: item, time: 'past' } }]);
        add([{ act: 'Confess', kind: 'own-up', tone: 'ashamed', content: { subject: I, verb: 'take', object: item, time: 'past' } }]);
        add([{ act: 'Accuse', tone: 'angry', content: { subject: you, verb: 'take', object: item, time: 'past' } }]);
      }
      add([{ act: 'Accuse', tone: 'angry', content: { subject: you, verb: 'get-into', object: find('liquor_cabinet'), time: 'past' } }]);
      short('Refuse', 'mine');
      short('Refuse', 'not-yet');
      short('Inform', 'dinner');
      short('Inform', 'film');
      short('Request', 'bed');
      short('Request', 'stop-it');
      // The chore rota and the curfew.
      short('Inform', 'rota');
      short('Request', 'chore');
      short('Inform', 'did-it');
      short('Ask', 'out');
      short('Ask', 'later');
      short('Agree', 'out');
      short('Agree', 'later');
      short('Refuse', 'out');
      short('Refuse', 'later');
      short('Refuse', 'chore-first');
      short('Refuse', 'after');
      short('Refuse', 'grounded');
      short('Request', 'on-time');
      short('Inform', 'excuse');
      short('Inform', 'deny-out');
      short('Confess', 'late');
      short('Complain', 'fire');
      add([{ act: 'Inform', kind: 'dream', tone: 'playful', link: 'and', content: { subject: find('fridge'), verb: 'chase', object: I, time: 'past' }, reason: { subject: third, verb: 'eat', object: find('sofa'), time: 'past' } }]);
      add([{ act: 'Inform', kind: 'dream', tone: 'afraid', link: 'and', content: { subject: I, verb: 'hug', object: find('bathtub'), time: 'past' }, reason: { subject: find('tv'), verb: 'hug', object: third, time: 'past' } }]);
      add([{ act: 'Inform', kind: 'mumble', content: { subject: third, verb: 'hide', object: find('vase'), time: 'past' } }], { alone: true });
      short('Agree', 'here');
      add([{ act: 'Request', kind: 'let-in', tone: 'irritated', content: say }], { alone: true });
      add([{ act: 'Ask', kind: 'out-there', tone: n % 2 === 0 ? 'irritated' : 'neutral', content: say }]);
      add([{ act: 'Refuse', kind: 'punish', tone: 'angry', content: { subject: you, verb: 'play', mode: 'is-not' } }]);

      // Jokes, each built from something real (section 8.6), and what comes of them.
      const mishaps: Clause[] = [...deeds, { subject: you, verb: 'burn', object: thing('the:food'), time: 'past' }, { subject: you, verb: 'drop', object: thing('the:plate'), time: 'past' }, { subject: you, verb: 'collapse', time: 'past' }];
      const mishap = mishaps[n % mishaps.length]!;
      const tease = (kind: string, content: Clause, extra: Partial<Thought> = {}): void => add([{ act: 'Tease', kind, tone: 'playful', content, ...extra }]);
      tease('callback', mishap);
      tease('outing', deeds[1]!, { reason: { subject: you, verb: 'do', object: n % 2 === 0 ? bath : watch }, name: 'Captain Flood' });
      tease('nick', deeds[0]!, { name: 'Professor Smash' });
      tease('exaggerate', { subject: you, verb: n % 2 === 0 ? 'laze' : 'snore', object: n % 2 === 0 ? find('sofa') : find('boiler') });
      tease('compare', { subject: you, verb: 'eat', object: find('bin') });
      const trait = ['messy', 'slow', 'silly'][n % 3]!;
      tease('worse', { subject: you, verb: 'be', object: thing(trait), amount: 70 }, { reason: { subject: find(['bin', 'washing_machine', 'toys'][n % 3]!), verb: 'be', object: thing(trait) } });
      tease('mimic', { subject: you, verb: 'say' });
      tease('self', { ...mishap, subject: I });
      tease('dad', { subject: you, verb: 'feel', object: thing(need === 'bladder' ? 'hunger' : need), amount });
      add([{ act: 'Disagree', kind: 'offence', tone: 'angry', content: say }, { act: 'Deny', kind: 'fault', tone: 'angry', content: say }]);
      add([
        { act: 'Request', kind: 'enough', tone: 'irritated', content: { subject: you, verb: 'stop' } },
        { act: 'Request', kind: 'apologise', tone: 'irritated', content: { subject: you, verb: 'apologise-to', object: third } },
      ]);
      add([{ act: 'Request', kind: 'leave-alone', tone: 'irritated', content: { subject: you, verb: 'tease', object: third } }]);
    });
  });
  return samples;
}
