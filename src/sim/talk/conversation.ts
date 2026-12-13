import type { ActionDef } from '../agent/actions.ts';
import { hasQuirk, type Character } from '../agent/character.ts';
import { MIN_SCORE, appeal, inBedtime, isFree, suits } from '../agent/decide.ts';
import { addStress } from '../agent/feelings.ts';
import { NEEDS, type Need } from '../agent/needs.ts';
import { bond } from '../agent/social.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE, dateAtTick } from '../core/calendar.ts';
import { lowerFirst, fill } from '../core/text.ts';
import { ACT_ON, believed, confidenceNow, findBelief, type Belief } from '../mind/beliefs.ts';
import { activityId, reason as reasonAbout } from '../mind/concepts.ts';
import { remember } from '../mind/memory.ts';
import { attitudeTo, grievance, settleWith, thinksBroken, wronged } from '../mind/mind.ts';
import { objectRef, person, thing, voiceRef, type Clause, type Ref, type Thought, type Tone } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import type { WorldObject } from '../world/types.ts';
import { dadJoke, failings, inclined, jokeAbout, jokeDue, land, landSelf, selfJoke, takeSides } from './humour.ts';
import { hasBusiness, intrigueReply, intrigueTopics, standsBy } from './intrigue.ts';
import { I, affinity, done, mark, more, short, toldLately, trustIn, type Candidate } from './moves.ts';
import { VERB_ALIAS } from './realise.ts';
import { caughtLying, deedOf, lies, plausibility, spots } from '../mind/secrets.ts';
import { badNews, clauseOf, factOf, hearers, homeworkSubject, learnWord, readingTicks, speak, stance, takeIn } from './speech.ts';
import type { Deal, Fact, Move, MoveData, Talk } from './types.ts';

/**
 * How a conversation runs (docs/design.md section 8.4). Someone comes with
 * something to say; each turn is answered from the listener's own state by a
 * small table of fitting replies; the matter is settled or given up, and the
 * talk drifts on to the next one or ends. Everything said is a thought first:
 * the listener takes in the thought, and the words are only what the player
 * reads (section 8.5).
 */
const MAX_TURNS = 10;
const MAX_TOPICS = 3;
/** People who talked this lately do not greet each other again. */
const GREET_EVERY = 2 * TICKS_PER_GAME_HOUR;
/** What a broken promise costs in Trust, and what a kept one earns. */
const BROKEN_TRUST = 12;
const KEPT_TRUST = 6;
/** Nobody mutters to themself more often than this. */
const MUTTER_EVERY = 45 * TICKS_PER_GAME_MINUTE;
/** How long a broken promise is held against a new one. */
const REMEMBERS_PROMISE = 14 * TICKS_PER_DAY;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export { mark, toldLately };

function worst(c: Character): { need: Need; value: number } {
  let need: Need = 'hunger';
  for (const n of NEEDS) if (c.needs[n] < c.needs[need]) need = n;
  return { need, value: c.needs[need] };
}

/** "I am starving": how low a need is, as a number that picks the word. */
function feels(c: Character, what: string, amount: number): Clause {
  return { subject: I(c), verb: 'feel', object: thing(what), amount: Math.max(0, Math.min(100, amount)) };
}

function feelsNeed(c: Character, need: Need): Clause {
  return feels(c, need, 100 - c.needs[need]);
}

/** What is weighing on someone most, as a clause: illness, pressure, sadness, or a need. */
export function trouble(c: Character): Clause | null {
  if (c.sick) return feels(c, 'sickness', 70);
  if (c.stress >= 60) return feels(c, 'stress', c.stress);
  const low = worst(c);
  if (low.value < 40) return feelsNeed(c, low.need);
  if (c.mood < -25) return feels(c, 'sadness', 30 - c.mood);
  return null;
}

function timeOfDay(sim: Sim): 'morning' | 'day' | 'evening' | 'night' {
  const hour = dateAtTick(sim.tick).hour;
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 18) return 'day';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'night';
}

/** The tick of the next 06:00. */
function nextMorning(sim: Sim): number {
  return (Math.floor(sim.tick / TICKS_PER_DAY) + 1) * TICKS_PER_DAY;
}

/** Whether there is schoolwork to be asked about: a weekday, after school. */
export function homeworkExpected(sim: Sim): boolean {
  const date = dateAtTick(sim.tick);
  return date.weekday !== 'Saturday' && date.weekday !== 'Sunday' && date.hour >= 15;
}

function activityOf(object: WorldObject, action: ActionDef): Ref {
  return thing(activityId(object.type.id, action.id));
}

function labelOf(object: WorldObject, action: ActionDef): string {
  return lowerFirst(fill(action.label, object.type.name));
}

/** A real thing about someone that could be held against them. */
function failing(c: Character): string | null {
  return failings(c).find((f) => f !== 'greedy' && f !== 'loud') ?? null;
}

/** A real thing about someone worth saying out loud. */
function virtue(c: Character): string | null {
  if (c.personality.kindness >= 70) return 'kind';
  if (c.skills.handiness >= 6) return 'handy';
  if (c.attributes.intelligence >= 8) return 'clever';
  if (hasQuirk(c, 'daredevil')) return 'brave';
  if (c.personality.playfulness >= 70) return 'funny';
  return null;
}

// ---------------------------------------------------------------------------
// Opening and closing a conversation
// ---------------------------------------------------------------------------

export function talkOf(sim: Sim, c: Character): Talk | null {
  if (c.talk === null) return null;
  return sim.talks.find((t) => t.id === c.talk) ?? null;
}

/** Starts a conversation, if there is a language to hold it in and both are free to talk. */
export function openTalk(sim: Sim, a: Character, b: Character, action: ActionDef): Talk | null {
  if (!sim.lang || a.talk !== null || b.talk !== null) return null;
  const talk: Talk = {
    id: sim.talkCount++,
    a: a.id,
    b: b.id,
    action: action.id,
    turns: 0,
    next: sim.tick + 4,
    last: null,
    it: null,
    topics: [],
    about: [],
    asking: action.id === 'chat' ? a.asking : null,
    joined: false,
    closing: false,
    over: false,
  };
  a.asking = null;
  a.talk = talk.id;
  b.talk = talk.id;
  sim.talks.push(talk);
  return talk;
}

export function closeTalk(sim: Sim, talk: Talk): void {
  talk.over = true;
  for (const id of [talk.a, talk.b]) {
    const c = sim.characters[id];
    if (c && c.talk === talk.id) c.talk = null;
  }
  const i = sim.talks.indexOf(talk);
  if (i >= 0) sim.talks.splice(i, 1);
}

/** One tick of a conversation. Returns false once it is over. */
export function stepTalk(sim: Sim, talk: Talk): boolean {
  if (talk.over) return false;
  if (sim.tick < talk.next) return true;
  if (talk.closing) return false;
  const move = nextMove(sim, talk);
  if (!move) return false;
  const speaker = sim.characters[move.speaker]!;
  const listener = sim.characters[move.speaker === talk.a ? talk.b : talk.a]!;
  const said = speak(sim, speaker, move.thoughts, { to: listener, talk, it: talk.it, ...(move.gesture ? { gesture: move.gesture } : {}) });
  // No fresh way to say it: they leave it at that.
  if (!said) return false;
  // What saying it brings about happens now that it has been said.
  if (move.said) {
    move.said();
    delete move.said;
  }
  if (said.hard) move.data = { ...move.data, hard: said.hard };
  if (said.sarcastic) move.data = { ...move.data, sarcastic: true };
  talk.turns++;
  talk.last = move;
  talk.it = subjectMatter(move.thoughts) ?? talk.it;
  talk.next = sim.tick + readingTicks(said.text);
  if (move.ends) talk.closing = true;
  // A row draws the others in: whoever is listening takes a side (section 8.5).
  if (talk.action === 'row' && talk.turns === 2) takeSides(sim, talk);
  return true;
}

/** What a turn was about, so that the next one can say "it". */
function subjectMatter(thoughts: readonly Thought[]): Ref | null {
  for (const thought of thoughts) {
    for (const clause of [thought.content, thought.reason]) {
      if (!clause) continue;
      if (clause.subject.kind === 'object' || clause.subject.kind === 'room') return clause.subject;
      const object = clause.object;
      if (object && (object.kind === 'object' || object.kind === 'room')) return object;
      if (object?.kind === 'thing' && (object.id === 'homework' || object.id.startsWith('food:'))) return object;
    }
  }
  return null;
}

function nextMove(sim: Sim, talk: Talk): Move | null {
  const a = sim.characters[talk.a]!;
  const b = sim.characters[talk.b]!;
  const last = talk.last;
  if (!last) {
    // Nobody says hello before picking a fight.
    const hello = talk.action === 'row' ? null : (greeting(sim, a, b) ?? greeting(sim, b, a));
    if (hello) return hello;
  } else {
    if (last.ends) return null;
    const speaker = last.speaker === a.id ? b : a;
    const other = last.speaker === a.id ? a : b;
    // A child may have a question of their own first. Otherwise a bystander who knows better puts a word in, or the one spoken to answers.
    const move = childTwist(sim, speaker, other, last) ?? (last.expects ? (interjection(sim, talk, last) ?? reply(sim, speaker, other, last)) : null);
    if (move) return move;
  }
  // What they came for.
  if (!talk.topics.includes('opening')) {
    talk.topics.push('opening');
    const first = opening(sim, talk, a, b);
    if (first) return first;
  }
  if (talk.action !== 'chat' || talk.turns >= MAX_TURNS || talk.topics.length > MAX_TOPICS) return null;
  // Then whatever else is on their minds.
  const first = last && last.speaker === a.id ? b : a;
  const next = freshTopic(sim, talk, a, b);
  if (next) return next;
  // Nothing more to say. Now and then one of them says so.
  if (talk.turns >= 4 && !talk.topics.includes('bye') && sim.rng.next() < 0.35) {
    talk.topics.push('bye');
    return { speaker: first.id, thoughts: [{ act: 'Farewell', content: { subject: I(first), verb: 'leave' } }], topic: 'bye', expects: false, ends: true };
  }
  return null;
}

/** A greeting in passing, outside any conversation: warm, or pointedly not. */
export function greet(sim: Sim, c: Character, other: Character, cold: boolean): void {
  if (!sim.lang || c.talk !== null || toldLately(c, other, 'greet', sim.tick, GREET_EVERY)) return;
  mark(c, other, 'greet', sim.tick);
  speak(sim, c, [{ act: 'Greet', kind: timeOfDay(sim), tone: cold ? 'cold' : 'warm', content: { subject: I(c), verb: 'greet', object: I(other) } }], { to: other });
}

/** Bursting outside a bathroom door: "Hurry up!" Not more than once in a while. */
export function hurry(sim: Sim, c: Character, occupant: Character): void {
  if (!sim.lang || c.talk !== null || toldLately(c, occupant, 'hurry', sim.tick, 8 * TICKS_PER_GAME_MINUTE)) return;
  mark(c, occupant, 'hurry', sim.tick);
  const own = c.speech.catchphrase !== undefined && c.speech.catchWhen?.includes('hurry') === true && sim.rng.next() < 0.5;
  speak(sim, c, [own ? catchphrase(c) : { act: 'Request', kind: 'hurry', tone: 'irritated', content: { subject: I(occupant), verb: 'hurry' } }], { to: occupant });
}

function greeting(sim: Sim, a: Character, b: Character): Move | null {
  if (toldLately(a, b, 'greet', sim.tick, GREET_EVERY)) return null;
  mark(a, b, 'greet', sim.tick);
  const cold = grievance(a, b.id) !== null;
  return {
    speaker: a.id,
    thoughts: [{ act: 'Greet', kind: timeOfDay(sim), tone: cold ? 'cold' : 'warm', content: { subject: I(a), verb: 'greet', object: I(b) } }],
    topic: 'greet',
    // Whoever has said hello already does not say it again.
    expects: !toldLately(b, a, 'greet', sim.tick, GREET_EVERY),
  };
}

/** What the one who started it came to say: by what they set out to do. */
function opening(sim: Sim, talk: Talk, a: Character, b: Character): Move | null {
  switch (talk.action) {
    case 'row': {
      const wrong = grievance(a, b.id);
      if (wrong?.clause) return { speaker: a.id, thoughts: [{ act: 'Accuse', tone: 'angry', content: { ...wrong.clause, time: 'past' } }], topic: 'row.open', expects: true };
      const fault = failing(b);
      if (fault) return { speaker: a.id, thoughts: [{ act: 'Complain', tone: 'angry', content: { subject: I(b), verb: 'be', object: thing(fault), amount: 80 } }], topic: 'row.open', expects: true };
      return { speaker: a.id, thoughts: [{ act: 'Complain', kind: 'fed-up', tone: 'angry', content: feels(a, 'stress', a.stress) }], topic: 'row.open', expects: true };
    }
    case 'comfort':
      // Asked a moment ago: no need to ask again, a kind word will do.
      if (toldLately(a, b, 'asked-wrong', sim.tick, 3 * TICKS_PER_GAME_HOUR)) {
        return { speaker: a.id, thoughts: [{ act: 'Comfort', tone: 'warm', content: { subject: I(a), verb: 'comfort', object: I(b) } }], topic: 'comfort.give', expects: true };
      }
      mark(a, b, 'asked-wrong', sim.tick);
      return { speaker: a.id, thoughts: [{ act: 'Ask', kind: 'wrong', tone: 'warm', content: { subject: I(b), verb: 'feel', object: thing('sadness') } }], topic: 'comfort.ask', expects: true };
    case 'sorry': {
      const wrong = grievance(b, a.id);
      const thought: Thought = { act: 'Apologise', tone: 'ashamed', content: { subject: I(a), verb: 'apologise-to', object: I(b) } };
      if (wrong?.clause) thought.reason = { ...wrong.clause, time: 'past' };
      return { speaker: a.id, thoughts: [thought], topic: 'sorry.say', expects: true };
    }
    default: {
      const asking = talk.asking;
      if (!asking) return null;
      const object = sim.world.objects[asking.object];
      const action = object ? sim.catalog.find(object.type.id, asking.action) : null;
      if (!object || !action) return null;
      return {
        speaker: a.id,
        thoughts: [{ act: 'Request', kind: 'permission', content: { subject: I(a), verb: 'do', object: activityOf(object, action), mode: 'can' } }],
        topic: 'permission',
        expects: true,
        data: { object: object.index, action: action.id },
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Choosing what to say (section 8.4)
// ---------------------------------------------------------------------------

/** A belief that is out of the ordinary, and so worth telling: something broken, mended, gone, or there for the taking. */
function newsworthy(sim: Sim, c: Character, belief: Belief): boolean {
  if (confidenceNow(belief, sim.tick) < ACT_ON) return false;
  if (belief.relation === 'works') return belief.object === 'no' || sim.tick - belief.tick < 6 * TICKS_PER_GAME_HOUR;
  if (belief.relation === 'holds') return belief.object === 'none';
  // A cake in the fridge is news for an afternoon, not for a week.
  if (belief.relation.startsWith('has:')) return belief.object === 'yes' && sim.tick - belief.tick < 6 * TICKS_PER_GAME_HOUR;
  if (belief.relation === 'homework') return belief.subject === homeworkSubject(c.id) && belief.object === 'done';
  return false;
}

function factKey(fact: Fact): string {
  return `fact:${fact.subject}/${fact.relation}=${fact.value}`;
}

/** Whether a newsworthy belief is news for this listener in particular. */
function newsFor(me: Character, you: Character, belief: Belief): boolean {
  // Not for the one who told them.
  if (belief.source.kind === 'told' && belief.source.by === you.id) return false;
  // "It works again" is only news to someone who heard from them, or told them, that it was broken.
  if (belief.relation === 'works' && belief.object === 'yes') return me.told[`${you.id}|${factKey({ subject: belief.subject, relation: 'works', value: 'no' })}`] !== undefined;
  // Homework done is news for a parent.
  if (belief.relation === 'homework') return me.relations[you.id]?.role === 'parent';
  return true;
}

/** Whether one person has something to tell another: a reason to go and talk (section 8.4, Starting). */
export function hasNews(sim: Sim, c: Character, other: Character): boolean {
  if (!sim.lang) return false;
  if (hasBusiness(sim, c, other)) return true;
  return c.beliefs.some(
    (b) => newsworthy(sim, c, b) && newsFor(c, other, b) && !toldLately(c, other, factKey({ subject: b.subject, relation: b.relation, value: b.object }), sim.tick),
  );
}

/** Something two people could do together that the first would enjoy right now. */
function jointActivity(sim: Sim, c: Character, other: Character, not?: string): { object: WorldObject; action: ActionDef; score: number } | null {
  let best: { object: WorldObject; action: ActionDef; score: number } | null = null;
  for (const object of sim.world.objects) {
    if ((object.type.capacity ?? 1) < 2 || object.broken || thinksBroken(c, object, sim.tick)) continue;
    if (sim.world.roomOf(object)?.owners.length) continue;
    for (const action of sim.catalog.own(object.type.id)) {
      if ((action.effects.fun ?? 0) <= 0 || action.sleep || action.hidden) continue;
      if (activityId(object.type.id, action.id) === not) continue;
      if (!isFree(object, c.id, 2) && !object.users.includes(other.id)) continue;
      const wanted = appeal(sim, c, object, action);
      if (wanted && wanted.score >= MIN_SCORE && (!best || wanted.score > best.score)) best = { object, action, score: wanted.score };
    }
  }
  return best;
}

function topics(sim: Sim, talk: Talk, me: Character, you: Character): Candidate[] {
  const tick = sim.tick;
  const list: Candidate[] = [];
  const add = (key: string, score: number, about: string[], make: () => Move): void => {
    if (talk.topics.includes(key) || toldLately(me, you, key, tick)) return;
    list.push({ key, score, about, make });
  };
  const type = (fact: Fact): string => (fact.subject.startsWith('object:') ? (sim.world.objects[Number(fact.subject.slice(7))]?.type.id ?? '') : '');

  // --- Open business with the listener: a wrong not yet settled.
  const wrong = grievance(me, you.id);
  if (wrong?.clause) {
    const clause: Clause = { ...wrong.clause, time: 'past' };
    add('wrong', 60, [], () => ({ speaker: me.id, thoughts: [{ act: 'Accuse', tone: 'cold', content: clause }], topic: 'wrong', expects: true, data: { clause, what: wrong.what } }));
  }

  // --- Deeds and what is known of them: questions, accusations, owning up, telling on, and tales (section 8.5).
  intrigueTopics(sim, me, you, add, talk.topics);

  // --- News: what they know of the house that the other may not.
  for (const belief of me.beliefs) {
    if (!newsworthy(sim, me, belief) || !newsFor(me, you, belief)) continue;
    const fact: Fact = { subject: belief.subject, relation: belief.relation, value: belief.object };
    const clause = clauseOf(sim, fact);
    if (!clause) continue;
    const good = !badNews(fact);
    const treat = fact.relation.startsWith('has:') && me.likes.includes(fact.relation.slice(4));
    const tone: Tone = treat || (good && me.stage === 'child') ? 'excited' : good ? 'neutral' : 'irritated';
    add(factKey(fact), 40 + (good ? 0 : 6), [type(fact), 'food'], () => ({ speaker: me.id, thoughts: [{ act: 'Inform', tone, content: clause }], topic: 'news', expects: true, data: { fact } }));
  }

  // --- A favour: something broken that the other could mend.
  if (me.stage === 'child' || me.skills.handiness < 4) {
    for (const belief of me.beliefs) {
      if (belief.relation !== 'works' || belief.object !== 'no' || confidenceNow(belief, tick) < ACT_ON) continue;
      if (you.stage !== 'adult' || you.skills.handiness < 5) continue;
      const object = sim.world.objects[Number(belief.subject.slice(7))];
      if (!object || you.errands.some((e) => e.object === object.index)) continue;
      add(`fix:${object.index}`, 38, [object.type.id], () => ({
        speaker: me.id,
        thoughts: [{ act: 'Request', kind: 'favour', content: { subject: I(you), verb: 'repair', object: objectRef(object.type.id, object.index), mode: 'can' } }],
        topic: 'fix',
        expects: true,
        data: { object: object.index },
      }));
    }
  }

  // --- Venting: the most pressing need or feeling, with its real cause.
  const low = worst(me);
  if (me.sick) add('vent:sick', 30, ['energy'], () => ({ speaker: me.id, thoughts: [{ act: 'Complain', tone: 'sad', content: feels(me, 'sickness', 70) }], topic: 'vent', expects: true, data: { need: 'energy' } }));
  else if (low.need === 'bladder' || low.need === 'bowel') {
    // Needing the toilet is a reason to go, not a subject.
    if (low.value < 30) add('go', 50, [], () => ({ speaker: me.id, thoughts: [{ act: 'Complain', content: feelsNeed(me, low.need) }], topic: 'go', expects: false, ends: true }));
  } else if (low.value < 42) {
    const blocked = reasonAbout(sim, me, low.need).blocked[0];
    const thought: Thought = { act: 'Complain', tone: me.stress >= 50 || low.value < 20 ? 'irritated' : 'sad', content: feelsNeed(me, low.need) };
    if (blocked) thought.reason = blocked;
    add(`vent:${low.need}`, 46 - low.value * 0.6, [low.need, 'food'], () => ({ speaker: me.id, thoughts: [thought], topic: 'vent', expects: true, data: { need: low.need } }));
  } else if (me.stress >= 60) {
    add('vent:stress', 28, [], () => ({ speaker: me.id, thoughts: [{ act: 'Complain', tone: 'irritated', content: feels(me, 'stress', me.stress) }], topic: 'vent', expects: true, data: {} }));
  }

  // --- Something to do together.
  if (me.needs.fun < 60 && !NEEDS.some((n) => me.alarms[n])) {
    const joint = jointActivity(sim, me, you);
    if (joint) {
      const { object, action } = joint;
      add(`propose:${object.type.id}.${action.id}`, 20 + (60 - me.needs.fun) * 0.4, [object.type.id, 'fun'], () => ({
        speaker: me.id,
        thoughts: [{ act: 'Propose', kind: 'together', tone: 'warm', content: { subject: I(me), verb: 'do', object: activityOf(object, action) } }],
        topic: 'propose',
        expects: true,
        data: { object: object.index, action: action.id },
      }));
    }
  }

  // --- What happened to them lately.
  const lexicon = sim.lang!.lexicon;
  me.recall.memories.forEach((memory) => {
    if (memory.source !== 'own' || !memory.clause || tick - memory.tick > TICKS_PER_DAY || Math.abs(memory.weight) < 20) return;
    if (memory.actor === you.id || memory.target === you.id || memory.what === 'misled') return;
    // Nobody brings up what shames them, or lets slip in passing what they did: that is owned up to, or kept quiet.
    if (memory.what === 'caught' || (memory.what === 'walked-in' && memory.target === me.id)) return;
    if (memory.deed !== undefined && memory.actor === me.id) return;
    const verb = memory.clause.verb;
    if (!lexicon.has('verb', VERB_ALIAS[verb] ?? verb)) return;
    const clause: Clause = { ...memory.clause, time: 'past' };
    add(`memory:${memory.what}:${memory.actor}`, 20 + Math.abs(memory.weight) / 4, [], () => ({
      speaker: me.id,
      thoughts: [{ act: 'Inform', tone: memory.weight < 0 ? 'irritated' : 'warm', content: clause }],
      topic: 'story',
      expects: true,
      data: { memory: memory.tick, clause },
    }));
  });

  // --- Finding out.
  const looksBad = you.mood < -25 || you.sick !== null || you.stress >= 60;
  add('how', 14 + (looksBad ? 14 : 0) + me.personality.kindness / 20, [], () => ({
    speaker: me.id,
    thoughts: [{ act: 'Ask', kind: looksBad ? 'wrong' : 'how', tone: 'warm', content: { subject: I(you), verb: 'feel', object: thing('gladness') } }],
    topic: 'how',
    expects: true,
  }));
  const busy = you.task;
  if (busy && busy.object !== null && busy.phase === 'doing' && !you.pose.asleep) {
    add('doing', 12, [sim.world.objects[busy.object]!.type.id], () => ({
      speaker: me.id,
      thoughts: [{ act: 'Ask', kind: 'doing', content: { subject: I(you), verb: 'do', object: thing('something'), time: 'now' } }],
      topic: 'doing',
      expects: true,
    }));
  }

  // --- Bonding: a kind word, or a dig.
  const good = virtue(you);
  if (good && affinity(me, you) >= 30 && me.personality.kindness >= 50) {
    add(`praise:${good}`, 9 + me.personality.kindness / 15, [], () => ({
      speaker: me.id,
      thoughts: [{ act: 'Praise', tone: 'warm', content: { subject: I(you), verb: 'be', object: thing(good), amount: 70 } }],
      topic: 'praise',
      expects: true,
    }));
  }
  // A joke at the other's expense, built from something true about them (section 8.6); or at their own.
  if (inclined(me) && jokeDue(sim, me) && !you.sick && !you.meltdown && me.stress < 70) {
    if (me.humour.style === 'self-mocking') {
      const own = selfJoke(sim, me);
      if (own) add(`joke:${own.key}`, 12 + me.personality.playfulness / 8, [], () => more(me, own.thoughts, 'tease.self', { joke: own }));
    } else if (affinity(me, you) >= 0 || me.personality.kindness < 45) {
      const joke = jokeAbout(sim, me, you);
      if (joke) add(`joke:${joke.key}`, 9 + me.personality.playfulness / 8 + (joke.apt ? 6 : 0) + (me.needs.fun < 50 ? 3 : 0), [], () => more(me, joke.thoughts, 'tease', { joke }));
    }
  }

  // --- Small talk, the fallback: what they are set on, what they like, the hour.
  const wish = me.desires.find((d) => d.kind === 'hobby');
  if (wish) {
    add(`wish:${wish.label}`, 14, ['fun'], () => ({
      speaker: me.id,
      thoughts: [{ act: 'Inform', tone: 'excited', content: { subject: I(me), verb: 'do', object: thing(`vp:${wish.label}`), mode: 'wants' } }],
      topic: 'wish',
      expects: true,
    }));
  }
  const food = me.likes[(me.id + Math.floor(tick / TICKS_PER_DAY)) % Math.max(1, me.likes.length)];
  if (food) {
    add(`like:${food}`, 9, ['food', `food:${food}`], () => ({
      speaker: me.id,
      thoughts: [{ act: 'Inform', content: { subject: I(me), verb: 'love', object: thing(`food:${food}`) } }],
      topic: 'like',
      expects: true,
      data: { word: food },
    }));
  }
  if (dateAtTick(tick).hour >= 21) {
    add('late', 8, ['energy'], () => ({ speaker: me.id, thoughts: [{ act: 'Inform', content: { subject: thing('it'), verb: 'be', object: thing('late') } }], topic: 'late', expects: true }));
  }
  return list;
}

/**
 * The next matter: the most pressing thing on either mind, leaning towards
 * what follows from the last one. Whoever came over gets their say first, and
 * after that they take turns.
 */
function freshTopic(sim: Sim, talk: Talk, a: Character, b: Character): Move | null {
  if (a.pose.asleep || b.pose.asleep) return null;
  const lastSpeaker = talk.last?.speaker;
  let best: { candidate: Candidate; me: Character; you: Character } | null = null;
  let bestScore = 8;
  for (const [me, you] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const candidate of topics(sim, talk, me, you)) {
      // Talk drifts along the links between things (fridge → food → dinner).
      const linked = candidate.about.some((x) => talk.about.includes(x) || talk.about.some((y) => sim.concepts.links.some((l) => (l.from === x && l.to === y) || (l.from === y && l.to === x))));
      let score = candidate.score + (linked ? 6 : 0) + sim.rng.next() * 4;
      if (me.id === talk.a && talk.topics.length <= 1) score += 5;
      if (me.id !== lastSpeaker) score += 3;
      if (score > bestScore) {
        best = { candidate, me, you };
        bestScore = score;
      }
    }
  }
  if (!best) return null;
  talk.topics.push(best.candidate.key);
  talk.about = best.candidate.about;
  mark(best.me, best.you, best.candidate.key, sim.tick);
  return best.candidate.make();
}

// ---------------------------------------------------------------------------
// Answering (section 8.4, the reply table)
// ---------------------------------------------------------------------------

/** A bystander who knows better says so (section 8.4, groups). Once per conversation. */
function interjection(sim: Sim, talk: Talk, last: Move): Move | null {
  if (talk.joined || last.topic !== 'news' || !last.data?.fact) return null;
  const speaker = sim.characters[last.speaker]!;
  for (const other of hearers(sim, speaker)) {
    if (other.id === talk.a || other.id === talk.b || other.talk !== null || other.meltdown) continue;
    const held = stance(other, last.data.fact, sim.tick);
    if (held.kind !== 'contrary' || !held.belief || held.belief.source.kind !== 'seen') continue;
    // Not against someone who has seen it since.
    const theirs = findBelief(speaker.beliefs, last.data.fact.subject, last.data.fact.relation);
    if (theirs && theirs.source.kind === 'seen' && theirs.tick >= held.belief.tick) continue;
    const own: Fact = { subject: held.belief.subject, relation: held.belief.relation, value: held.belief.object };
    const clause = clauseOf(sim, own);
    if (!clause) continue;
    talk.joined = true;
    // The two who were talking take it from the one who saw.
    for (const id of [talk.a, talk.b]) {
      const c = sim.characters[id]!;
      takeIn(sim, c, own, { kind: 'told', by: other.id }, trustIn(c, other), true);
      // Both heard it: neither needs to tell the other.
      mark(c, sim.characters[id === talk.a ? talk.b : talk.a]!, factKey(own), sim.tick);
    }
    return done(other, [{ act: 'Disagree', content: clause, report: { by: I(other), verb: 'see' } }], 'news.chime');
  }
  return null;
}

/** The ways of children (section 8.3): a word they do not know, sarcasm taken at its word, and "Why?". */
function childTwist(sim: Sim, me: Character, you: Character, last: Move): Move | null {
  if (me.stage !== 'child' || !sim.lang) return null;
  const word = last.data?.hard;
  if (word && !me.words.includes(word) && sim.lang.lexicon.meaningOf(word) && sim.rng.next() < 0.7) {
    const found = sim.lang.lexicon.meaningOf(word)!;
    const plain = sim.lang.lexicon.plain(found.entry.kind, found.entry.meaning);
    if (plain && plain.text !== word) {
      return more(me, [{ act: 'Ask', kind: 'word', content: { subject: thing(`word:${word}`), verb: 'mean', object: thing(`word:${word}`) } }], 'word', { word, back: last });
    }
  }
  if (last.data?.sarcastic) {
    // "Oh great" is taken at its word. What was said is heard all the same.
    if (last.data.fact) takeIn(sim, me, last.data.fact, { kind: 'told', by: you.id }, trustIn(me, you));
    return more(me, [short(me, 'Agree', 'good', 'excited')], 'literal');
  }
  const depth = last.data?.depth ?? 0;
  const explains = last.thoughts.some((t) => t.act === 'Refuse' || t.kind === 'because' || t.kind === 'advise');
  if (explains && depth < 2 && me.personality.curiosity >= 60 && sim.rng.next() < 0.5) {
    const next = last.data?.why;
    return more(me, [{ act: 'Ask', kind: 'why', content: { subject: I(you), verb: 'say' } }], 'why', { depth: depth + 1, back: last.data?.back ?? last, ...(next ? { reason: next } : {}) });
  }
  return null;
}

function reply(sim: Sim, me: Character, you: Character, last: Move): Move | null {
  const tick = sim.tick;
  const data = last.data ?? {};
  // Deeds, tales and threats have a table of their own (section 8.5).
  const intrigue = intrigueReply(sim, me, you, last);
  if (intrigue !== undefined) return intrigue;
  switch (last.topic) {
    case 'greet': {
      mark(me, you, 'greet', tick);
      const cold = grievance(me, you.id) !== null;
      return done(me, [{ act: 'Greet', kind: timeOfDay(sim), tone: cold ? 'cold' : 'warm', content: { subject: I(me), verb: 'greet', object: I(you) } }], 'greet.back');
    }

    // --- Children's questions, answered.
    case 'word': {
      const word = data.word!;
      learnWord(sim, you, me, word, false);
      return more(me, [{ act: 'Inform', kind: 'define', content: { subject: thing(`word:${word}`), verb: 'mean', object: thing(`word:${word}`) } }], 'word.define', data.back ? { back: data.back } : {});
    }
    case 'word.define': {
      // Now that the word is clear, what was said can be answered.
      const back = data.back;
      const answer = back && back.expects ? reply(sim, me, you, { ...back, data: { ...back.data, hard: undefined } }) : null;
      return answer ?? done(me, [short(me, 'Agree', 'yield')], 'word.got');
    }
    case 'literal':
      return done(me, [short(me, 'Disagree', 'meant-not')], 'literal.groan');
    case 'why': {
      // The chain of reasons, until the grown-up runs out: "Because I said so."
      const back = data.back ? { back: data.back } : {};
      if (data.reason) return more(me, [{ act: 'Inform', kind: 'because', content: data.reason, reason: data.reason }], 'why.because', { depth: data.depth ?? 1, ...back });
      return more(me, [{ act: 'Inform', kind: 'said-so', content: { subject: I(me), verb: 'say' } }], 'why.said-so', { depth: 2, ...back });
    }
    case 'why.because':
    case 'why.said-so': {
      // The question is answered: now what was said can be.
      const back = data.back;
      return back && back.expects ? reply(sim, me, you, back) : null;
    }

    // --- Inform: agree, doubt, disagree with own belief.
    case 'news': {
      const fact = data.fact!;
      // What they were just told they need not tell back.
      mark(me, you, factKey(fact), tick);
      const held = stance(me, fact, tick);
      if (held.kind === 'same') return done(me, [short(me, 'Agree', 'know')], 'news.known');
      if (held.kind === 'contrary' && held.belief) {
        const own: Fact = { subject: held.belief.subject, relation: held.belief.relation, value: held.belief.object };
        const clause = clauseOf(sim, own);
        const source = held.belief.source;
        // What they saw themselves, or hold from someone they trust more than the speaker, they stand by.
        if (clause && (source.kind === 'seen' || confidenceNow(held.belief, tick) >= trustIn(me, you))) {
          const by: Ref = source.kind === 'told' ? person(source.by) : source.kind === 'voice' ? voiceRef() : I(me);
          mark(me, you, factKey(own), tick);
          return more(me, [{ act: 'Disagree', content: clause, report: { by, verb: source.kind === 'seen' ? 'see' : 'say' } }], 'news.disagree', { fact: own, claim: fact });
        }
      }
      if (takeIn(sim, me, fact, { kind: 'told', by: you.id }, trustIn(me, you))) {
        // Someone handy who hears that a thing is broken says they will see to it.
        const object = fact.relation === 'works' && fact.value === 'no' ? sim.world.objects[Number(fact.subject.slice(7))] : undefined;
        if (object && me.stage === 'adult' && me.skills.handiness >= 5 && !NEEDS.some((n) => me.alarms[n])) return promiseRepair(sim, me, you, object, false);
        return done(me, [short(me, 'Agree', badNews(fact) ? 'oh-no' : 'good')], 'news.taken');
      }
      return more(me, [short(me, 'Disagree', 'doubt')], 'news.doubt', { fact });
    }
    case 'news.disagree': {
      // `me` made the claim; `you` holds otherwise. Who gives way?
      const claim = data.claim!;
      const theirs = data.fact!;
      const mine = findBelief(me.beliefs, claim.subject, claim.relation);
      const yours = findBelief(you.beliefs, theirs.subject, theirs.relation);
      const clause = clauseOf(sim, claim);
      if (mine && clause) {
        const source = mine.source;
        const sawLater = source.kind === 'seen' && (!yours || yours.source.kind !== 'seen' || mine.tick >= yours.tick);
        const trustsMore = source.kind !== 'seen' && confidenceNow(mine, tick) > trustIn(me, you);
        if (sawLater || trustsMore) {
          const by: Ref = source.kind === 'told' ? person(source.by) : source.kind === 'voice' ? voiceRef() : I(me);
          const thoughts: Thought[] = [{ act: 'Disagree', kind: 'insist', tone: 'excited', content: clause, report: { by, verb: source.kind === 'seen' ? 'see' : 'say' } }];
          if (me.speech.catchphrase && me.speech.catchWhen?.includes('insist')) thoughts.push(catchphrase(me));
          return more(me, thoughts, 'news.insist', { fact: claim, claim: theirs });
        }
      }
      takeIn(sim, me, theirs, { kind: 'told', by: you.id }, Math.max(trustIn(me, you), ACT_ON), true);
      return done(me, [short(me, 'Agree', 'yield')], 'news.yield');
    }
    case 'news.insist': {
      // `you` insists. `me` gives way only to someone who saw it later than they did,
      // and not even then if they have it from someone they trust more.
      const claim = data.fact!;
      const mine = findBelief(me.beliefs, data.claim!.subject, data.claim!.relation);
      const yours = findBelief(you.beliefs, claim.subject, claim.relation);
      const trustsMore = mine !== undefined && mine.source.kind !== 'seen' && confidenceNow(mine, tick) > trustIn(me, you);
      if (!trustsMore && yours && yours.source.kind === 'seen' && (!mine || mine.source.kind !== 'seen' || yours.tick > mine.tick)) {
        takeIn(sim, me, claim, { kind: 'told', by: you.id }, Math.max(trustIn(me, you), ACT_ON), true);
        return done(me, [short(me, 'Agree', 'yield')], 'news.yield');
      }
      return done(me, [short(me, 'Disagree', 'stand')], 'news.stand');
    }
    case 'news.doubt': {
      const fact = data.fact!;
      const mine = findBelief(me.beliefs, fact.subject, fact.relation);
      const clause = clauseOf(sim, fact);
      if (!mine || !clause) return null;
      const by: Ref = mine.source.kind === 'told' ? person(mine.source.by) : mine.source.kind === 'voice' ? voiceRef() : I(me);
      // Hearing how they know is enough for anyone who trusts them at all.
      takeIn(sim, you, fact, { kind: 'told', by: me.id }, Math.max(trustIn(you, me), ACT_ON), mine.source.kind === 'seen');
      return done(me, [{ act: 'Disagree', kind: 'insist', content: clause, report: { by, verb: mine.source.kind === 'seen' ? 'see' : 'say' } }], 'news.sure');
    }

    // --- A favour asked.
    case 'fix': {
      const object = sim.world.objects[data.object!]!;
      if (!takeIn(sim, me, { subject: `object:${object.index}`, relation: 'works', value: 'no' }, { kind: 'told', by: you.id }, trustIn(me, you))) {
        return done(me, [short(me, 'Disagree', 'doubt')], 'fix.doubt');
      }
      const alarm = NEEDS.find((n) => me.alarms[n]);
      if (alarm) return done(me, [{ act: 'Refuse', content: { subject: I(me), verb: 'repair' }, reason: feelsNeed(me, alarm) }], 'fix.refuse');
      if (me.needs.energy < 25) return done(me, [{ act: 'Refuse', content: { subject: I(me), verb: 'repair' }, reason: feelsNeed(me, 'energy') }], 'fix.refuse');
      return promiseRepair(sim, me, you, object, true);
    }
    case 'fix.promise':
      return done(me, [{ act: 'Thank', tone: 'warm', content: { subject: I(me), verb: 'thank', object: I(you) } }], 'fix.thanks');

    // --- Complain: comfort, advise, dismiss, complain back.
    case 'vent': {
      const need = data.need as Need | undefined;
      // What they gave as the reason is heard too: "The fridge is empty."
      for (const thought of last.thoughts) {
        const fact = thought.reason ? factOf(thought.reason) : null;
        if (fact) takeIn(sim, me, fact, { kind: 'told', by: you.id }, trustIn(me, you));
      }
      // No need to ask how they are after that.
      mark(me, you, 'how', tick);
      const about = attitudeTo(sim, me, you).word;
      if (about === 'cold' || about === 'hostile' || me.personality.kindness < 40) return done(me, [short(me, 'Disagree', 'dismiss')], 'vent.dismiss');
      // "I am hungry." "Hi, Hungry. I am Dad." Not to someone who is really in a state.
      const said = last.thoughts[0]?.content;
      if (me.humour.style === 'dad' && said && you.stress < 60 && !you.sick && !toldLately(me, you, 'dad-joke', tick, 6 * TICKS_PER_GAME_HOUR) && sim.rng.next() < 0.5) {
        const joke = dadJoke(said);
        if (joke) {
          mark(me, you, 'dad-joke', tick);
          return more(me, joke.thoughts, 'tease', { joke });
        }
      }
      // "Me too" only for the very thing complained of.
      const of = last.thoughts[0]?.content.object;
      if (need && NEEDS.includes(need) && me.needs[need] < 45 && of?.kind === 'thing' && of.id === need) return done(me, [{ act: 'Agree', kind: 'me-too', content: feelsNeed(me, need) }], 'vent.me-too');
      if (need && NEEDS.includes(need) && need !== 'social') {
        // Advice from what the adviser believes: no use sending anyone to a fridge they think is empty.
        const way = reasonAbout(sim, me, need, you);
        if (way.object && way.action && !way.action.hidden) {
          return more(me, [{ act: 'Propose', kind: 'advise', tone: 'warm', content: { subject: I(you), verb: 'do', object: activityOf(way.object, way.action) } }], 'vent.advise', {
            object: way.object.index,
            action: way.action.id,
            why: feelsNeed(you, need),
          });
        }
      }
      return more(me, [{ act: 'Comfort', tone: 'warm', content: { subject: I(me), verb: 'comfort', object: I(you) } }], 'vent.comfort');
    }
    case 'vent.advise': {
      const object = sim.world.objects[data.object!]!;
      const action = sim.catalog.find(object.type.id, data.action!);
      if (!action) return null;
      if (!suits(sim, me, object, action)) return done(me, [{ act: 'Refuse', content: { subject: I(me), verb: 'do', object: activityOf(object, action), mode: 'is-not' } }], 'vent.declined');
      me.intent = { object: object.index, action: data.action!, until: tick + 30 * TICKS_PER_GAME_MINUTE };
      return done(me, [short(me, 'Agree', 'accept')], 'vent.taken', { ends: true });
    }
    case 'vent.comfort':
    case 'comfort.give':
      bond(me, you, 1, 0);
      return done(me, [{ act: 'Thank', tone: 'warm', content: { subject: I(me), verb: 'thank', object: I(you) } }], 'thanks');

    // --- Propose: accept, refuse with the real reason, counter-propose.
    case 'propose':
    case 'propose.counter': {
      const object = sim.world.objects[data.object!]!;
      const action = sim.catalog.find(object.type.id, data.action!)!;
      const refuse = (reason?: Clause): Move =>
        done(me, [{ act: 'Refuse', content: { subject: I(me), verb: 'do', object: activityOf(object, action), mode: 'is-not' }, ...(reason ? { reason } : {}) }], 'propose.refuse');
      const alarm = NEEDS.find((n) => me.alarms[n]) ?? (me.needs.bladder < 30 ? 'bladder' : undefined);
      if (alarm) return refuse(feelsNeed(me, alarm));
      if (me.task?.commanded) return refuse({ subject: I(me), verb: 'be', object: thing('busy') });
      if (inBedtime(me, tick)) return refuse({ subject: thing('it'), verb: 'be', object: thing('late') });
      const wanted = appeal(sim, me, object, action);
      // Company counts: with someone they like they are easier to win over.
      const liking = Math.max(0, me.relations[you.id]?.affinity ?? 0) / 40;
      if (wanted && wanted.score + liking >= MIN_SCORE) {
        const until = tick + 30 * TICKS_PER_GAME_MINUTE;
        me.intent = { object: object.index, action: action.id, until };
        you.intent = { object: object.index, action: action.id, until };
        sim.record('agreed', you, `${you.name} and ${me.name} agreed to ${labelOf(object, action)} together.`, { person: me.id, object: object.index });
        return done(me, [short(me, 'Agree', 'accept', 'warm')], 'propose.accept', { ends: true });
      }
      if (action.hobby && (me.hobbies[action.hobby] ?? 0) < 30) return refuse({ subject: I(me), verb: 'like', object: activityOf(object, action), mode: 'is-not' });
      // Something they would rather do, if there is anything. Only one counter-offer.
      const other = last.topic === 'propose' ? jointActivity(sim, me, you, activityId(object.type.id, action.id)) : null;
      if (other) {
        return more(me, [{ act: 'Propose', kind: 'counter', content: { subject: I(me), verb: 'do', object: activityOf(other.object, other.action) } }], 'propose.counter', {
          object: other.object.index,
          action: other.action.id,
        });
      }
      if (me.needs.energy < 30) return refuse(feelsNeed(me, 'energy'));
      return refuse();
    }

    // --- Leave asked, a deal offered, and memory deciding (section 8.8).
    case 'permission':
      return answerLeave(sim, me, you, data);
    case 'permission.refuse': {
      // Done already: say so.
      if (me.homework === 'done') {
        return more(me, [{ act: 'Inform', content: { subject: I(me), verb: 'do', object: thing('homework'), time: 'perfect' } }], 'permission.claim', data);
      }
      // Not done, and says it is (section 8.5): once a day at most.
      // Not to someone who would not believe a word of it.
      if (!toldLately(me, you, 'homework-lie', tick) && plausibility(you, me) >= 50 && lies(sim, me)) {
        mark(me, you, 'homework-lie', tick);
        return more(me, [{ act: 'Inform', content: { subject: I(me), verb: 'do', object: thing('homework'), time: 'perfect' } }], 'permission.claim', { ...data, lie: true });
      }
      const heated = me.stress >= 60 || (me.personality.calm < 35 && me.mood < -20);
      if (heated) return stormOff(sim, me, you, data);
      // The weak-willed bargain: a trade, and a promise.
      if (me.attributes.willpower < 5) {
        const offer: Thought = {
          act: 'Offer',
          link: 'if',
          content: { subject: I(me), verb: 'do', object: thing('homework'), time: 'future', how: ['later'] },
          reason: { subject: I(me), verb: 'play', how: ['for-an-hour'] },
        };
        return more(me, [offer, { act: 'Promise', content: { subject: I(me), verb: 'promise' } }], 'permission.offer', data);
      }
      // The dutiful give in, and go and do it.
      const desk = homeworkPlace(sim, me);
      if (desk) me.intent = { object: desk.object.index, action: desk.action.id, until: tick + 60 * TICKS_PER_GAME_MINUTE };
      return done(me, [short(me, 'Agree', 'accept')], 'permission.obey', { ends: true });
    }
    case 'permission.claim': {
      const fact: Fact = { subject: homeworkSubject(you.id), relation: 'homework', value: 'done' };
      // A perceptive parent may see through it there and then.
      if (data.lie && spots(sim, me, you)) {
        caughtLying(sim, me, you, 'the homework');
        return done(me, [short(me, 'Disagree', 'not-believe', 'cold')], 'permission.no', { ends: true });
      }
      if (takeIn(sim, me, fact, { kind: 'told', by: you.id }, trustIn(me, you))) {
        allow(sim, you, me, data);
        return done(me, [short(me, 'Agree', 'accept')], 'permission.yes', { ends: true });
      }
      return done(me, [short(me, 'Disagree', 'doubt')], 'permission.no', { ends: true });
    }
    case 'permission.offer': {
      const object = sim.world.objects[data.object!]!;
      const action = sim.catalog.find(object.type.id, data.action!)!;
      // A deal broken not long ago is remembered, and decides it.
      const broken = me.recall.memories.find((m) => m.what === 'broke-promise' && m.actor === you.id && tick - m.tick < REMEMBERS_PROMISE);
      if (!broken && trustIn(me, you) >= 50) {
        allow(sim, you, me, data);
        makeDeal(sim, you, me, 'homework', bedtimeOf(sim, you));
        sim.record('deal', you, `${you.name} and ${me.name} made a deal: ${labelOf(object, action)} for an hour now, homework after.`, {
          person: me.id,
          thought: { act: 'Promise', content: { subject: I(you), verb: 'do', object: thing('homework'), time: 'future', how: ['later'] } },
        });
        return done(me, [short(me, 'Agree', 'accept')], 'permission.deal', { ends: true });
      }
      const thoughts: Thought[] = [];
      if (broken) thoughts.push({ act: 'Remind', content: { subject: I(you), verb: 'promise', time: 'past', how: [whenWord(broken.tick, tick), 'too'] } });
      thoughts.push({ act: 'Refuse', kind: 'first', content: { subject: I(you), verb: 'do', object: thing('homework'), mode: 'must', how: ['first'] } });
      return more(me, thoughts, 'permission.refuse2', data);
    }
    case 'permission.refuse2':
      return stormOff(sim, me, you, data);

    // --- A wrong brought up: apologise, or brush it off.
    case 'wrong': {
      // Accused, they say: and so they were, by someone who still thinks they did it.
      if (data.what === 'accused' && standsBy(sim, me, you)) return more(me, [{ act: 'Accuse', kind: 'admit', tone: 'cold', content: { subject: I(you), verb: 'do' } }], 'wrong.dismiss');
      const sorry = me.desires.some((d) => d.kind === 'make-up' && d.person === you.id) || me.personality.kindness >= 55;
      if (sorry) {
        const thought: Thought = { act: 'Apologise', tone: 'ashamed', content: { subject: I(me), verb: 'apologise-to', object: I(you) } };
        if (data.clause) thought.reason = data.clause;
        return more(me, [thought], 'wrong.sorry');
      }
      return more(me, [short(me, 'Disagree', 'dismiss', 'cold')], 'wrong.dismiss');
    }
    case 'wrong.sorry':
      // An apology is accepted, and that settles it.
      if (settleWith(sim, me, you, 'apology')) {
        bond(you, me, 2, 5);
        sim.record('sorry', you, `${you.name} said sorry to ${me.name}.`, { person: me.id });
      }
      return done(me, [short(me, 'Agree', 'forgive')], 'wrong.forgiven');
    case 'wrong.dismiss':
      addStress(sim, me, 6);
      return done(me, [{ act: 'Farewell', kind: 'storm', tone: 'angry', content: { subject: I(me), verb: 'leave' } }], 'wrong.left', { ends: true, gesture: '😤' });

    // --- Ask: answer.
    case 'how':
    case 'how.back': {
      const bad = trouble(me);
      const answer: Thought = { act: 'Inform', kind: 'answer', tone: bad ? 'sad' : 'neutral', content: bad ?? feels(me, 'gladness', Math.max(25, Math.min(95, 45 + me.mood * 0.6))) };
      if (bad) return more(me, [answer], 'how.bad');
      // The sociable ask back.
      if (last.topic === 'how' && me.personality.extraversion >= 55) {
        return more(me, [answer, { act: 'Ask', kind: 'your-turn', content: { subject: I(you), verb: 'feel', object: thing('gladness') } }], 'how.back');
      }
      return done(me, [answer], 'how.fine');
    }
    case 'how.bad':
      // They have said what is wrong: no need to say it again in a minute.
      for (const key of ['vent:sick', 'vent:stress', `vent:${worst(you).need}`]) mark(you, me, key, tick);
      if (me.personality.kindness >= 50) return more(me, [{ act: 'Comfort', tone: 'warm', content: { subject: I(me), verb: 'comfort', object: I(you) } }], 'vent.comfort');
      return done(me, [short(me, 'Agree', 'oh-no')], 'how.oh');
    case 'doing': {
      const task = me.task;
      if (!task || task.object === null) return done(me, [short(me, 'Agree', 'nothing')], 'doing.nothing');
      const object = sim.world.objects[task.object]!;
      const action = sim.catalog.find(object.type.id, task.action);
      if (!action || action.hidden) return done(me, [short(me, 'Agree', 'nothing')], 'doing.nothing');
      return done(me, [{ act: 'Inform', content: { subject: I(me), verb: 'do', object: activityOf(object, action), time: 'now' } }], 'doing.answer');
    }

    // --- What happened to them: sympathy, or a laugh.
    case 'story': {
      const memory = you.recall.memories.find((m) => m.tick === data.memory && m.source === 'own' && m.clause?.verb === data.clause?.verb);
      // Heard, not lived: it weighs less, and it is nobody's open wrong.
      if (memory && data.clause) remember(me.recall, { ...memory, source: 'told', by: you.id, weight: memory.weight * 0.5, clause: data.clause, open: false }, me.id);
      if (!memory || memory.weight >= 0) return done(me, [short(me, 'Agree', 'good')], 'story.glad');
      if (memory.what === 'prank' && me.personality.playfulness >= 60) return done(me, [short(me, 'Agree', 'laugh', 'playful')], 'story.laugh');
      if (me.personality.kindness >= 55) return more(me, [{ act: 'Comfort', tone: 'warm', content: { subject: I(me), verb: 'comfort', object: I(you) } }], 'vent.comfort');
      return done(me, [short(me, 'Agree', 'oh-no')], 'story.oh');
    }

    // --- Praise and teasing: thanks, a laugh, a dig back, or offence.
    case 'praise':
      bond(me, you, 1, 0);
      return done(me, [{ act: 'Thank', tone: 'warm', content: { subject: I(me), verb: 'thank', object: I(you) } }], 'thanks');
    case 'tease':
    case 'tease.back': {
      // How it lands: laughed along with, answered in kind, or taken badly (section 8.6).
      const joke = data.joke;
      if (!joke) return done(me, [short(me, 'Agree', 'laugh', 'playful')], 'tease.laugh');
      const landing = land(sim, you, me, joke);
      const extra = landing.gesture ? { gesture: landing.gesture } : {};
      if (landing.comeback && last.topic === 'tease') return more(me, landing.thoughts, 'tease.back', { joke: landing.comeback }, extra);
      if (landing.comeback) return done(me, [short(me, 'Agree', 'laugh', 'playful')], 'tease.laugh');
      if (landing.reaction === 'laughs' || landing.reaction === 'groans') return done(me, landing.thoughts, `tease.${landing.reaction}`, extra);
      return done(me, landing.thoughts, 'tease.hurt', { ...extra, ends: landing.reaction !== 'hurt' });
    }
    case 'tease.self': {
      // A joke at their own expense offends nobody: a laugh, or a kind word.
      const laughs = data.joke ? landSelf(sim, you, data.joke) : 0;
      if (hearers(sim, you).includes(me) && me.react?.icon === '😂') return done(me, [short(me, 'Agree', 'laugh', 'playful')], 'tease.laugh');
      if (me.personality.kindness >= 60 && laughs === 0) return more(me, [{ act: 'Comfort', tone: 'warm', content: { subject: I(me), verb: 'comfort', object: I(you) } }], 'vent.comfort');
      return done(me, [short(me, 'Disagree', 'groan')], 'tease.groans');
    }

    // --- Small talk.
    case 'wish':
      if (me.personality.kindness >= 50) return done(me, [{ act: 'Praise', kind: 'cheer', tone: 'warm', content: { subject: I(you), verb: 'do' } }], 'wish.cheer');
      return done(me, [short(me, 'Disagree', 'dismiss')], 'wish.shrug');
    case 'like': {
      const food = data.word!;
      if (me.likes.includes(food)) return done(me, [short(me, 'Agree', 'so-do-i')], 'like.too');
      if (me.hates.includes(food)) return done(me, [{ act: 'Disagree', content: { subject: I(me), verb: 'hate', object: thing(`food:${food}`) } }], 'like.not');
      return done(me, [{ act: 'Agree', content: { subject: I(me), verb: 'say' } }], 'like.ok');
    }
    case 'late':
      return done(me, [{ act: 'Agree', content: { subject: I(me), verb: 'say' } }], 'late.yes');

    // --- A row: a word back, and someone storms off.
    case 'row.open': {
      if (me.desires.some((d) => d.kind === 'make-up' && d.person === you.id)) {
        return more(me, [{ act: 'Apologise', tone: 'ashamed', content: { subject: I(me), verb: 'apologise-to', object: I(you) } }], 'row.sorry');
      }
      const fault = failing(you);
      if (fault && me.personality.calm < 60) {
        return more(me, [{ act: 'Complain', tone: 'angry', content: { subject: I(you), verb: 'be', object: thing(fault), amount: 80 } }], 'row.back');
      }
      return more(me, [short(me, 'Disagree', 'dismiss', 'cold')], 'row.back');
    }
    case 'row.sorry':
      return done(me, [short(me, 'Disagree', 'unforgive', 'angry')], 'row.end', { ends: true });
    case 'row.back':
      return more(me, [{ act: 'Request', kind: 'stop', tone: 'angry', content: { subject: I(you), verb: 'stop' } }], 'row.stop');
    case 'row.stop':
      return done(me, [{ act: 'Farewell', kind: 'storm', tone: 'angry', content: { subject: I(me), verb: 'leave' } }], 'row.end', { ends: true, gesture: '💢' });

    // --- Comforting: what is wrong, and a kind word for it.
    case 'comfort.ask': {
      if (me.meltdown && me.meltdown.style !== 'cry') return done(me, [{ act: 'Complain', kind: 'enough', tone: 'angry', content: feels(me, 'stress', me.stress) }], 'comfort.no', { ends: true });
      const bad = trouble(me) ?? feels(me, 'sadness', 50);
      const thought: Thought = { act: 'Complain', tone: 'sad', content: bad };
      const hurt = me.recall.memories.find((m) => m.clause && m.target === me.id && m.actor !== null && m.actor !== me.id && m.actor !== you.id && m.weight <= -20 && tick - m.tick < 6 * TICKS_PER_GAME_HOUR);
      if (hurt?.clause && bad.object?.kind === 'thing' && (bad.object.id === 'stress' || bad.object.id === 'sadness')) thought.reason = { ...hurt.clause, time: 'past' };
      return more(me, [thought], 'comfort.tell');
    }
    case 'comfort.tell':
      return more(me, [{ act: 'Comfort', tone: 'warm', content: { subject: I(me), verb: 'comfort', object: I(you) } }], 'comfort.give', undefined, { ends: false });

    // --- Saying sorry.
    case 'sorry.say':
      return done(me, [short(me, 'Agree', grievance(me, you.id) ? 'forgive' : 'nothing')], 'sorry.end', { ends: true });

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Leave, deals and promises
// ---------------------------------------------------------------------------

/** Where and how someone does their homework. */
export function homeworkPlace(sim: Sim, c: Character): { object: WorldObject; action: ActionDef } | null {
  let fallback: { object: WorldObject; action: ActionDef } | null = null;
  for (const object of sim.world.objects) {
    const action = sim.catalog.own(object.type.id).find((a) => a.duty === 'homework');
    if (!action) continue;
    if (sim.world.roomOf(object)?.owners.includes(c.name)) return { object, action };
    fallback ??= { object, action };
  }
  return fallback;
}

/** When someone's day ends: the tick of their bedtime today, or two hours from now if that is past. */
function bedtimeOf(sim: Sim, c: Character): number {
  const start = Math.floor(sim.tick / TICKS_PER_DAY) * TICKS_PER_DAY;
  // The day starts at 06:00: a teen's bedtime of 22:00 is sixteen hours in.
  const bed = start + (c.stage === 'child' ? 14.5 : 16) * TICKS_PER_GAME_HOUR + (hasQuirk(c, 'night-owl') ? 1.5 * TICKS_PER_GAME_HOUR : 0);
  return Math.max(bed, sim.tick + 2 * TICKS_PER_GAME_HOUR);
}

function whenWord(then: number, now: number): string {
  const days = Math.floor(now / TICKS_PER_DAY) - Math.floor(then / TICKS_PER_DAY);
  if (days <= 0) return 'earlier';
  if (days === 1) return 'yesterday';
  if (days <= 4) return 'the-other-day';
  return 'last-week';
}

/** A parent answers a child who asks leave: yes if the homework is done as far as they know, no if not. */
function answerLeave(sim: Sim, parent: Character, child: Character, data: MoveData): Move {
  const done_ = believed(parent.beliefs, homeworkSubject(child.id), 'homework', sim.tick) === 'done';
  if (done_ || !homeworkExpected(sim)) {
    allow(sim, child, parent, data);
    return done(parent, [short(parent, 'Agree', 'accept')], 'permission.yes', { ends: true });
  }
  if (!child.forbidden?.punished) child.forbidden = { group: 'screen', until: nextMorning(sim) };
  return more(
    parent,
    [{ act: 'Refuse', content: { subject: I(parent), verb: 'allow' }, reason: { subject: I(child), verb: 'do', object: thing('homework'), time: 'perfect', mode: 'is-not' } }],
    'permission.refuse',
    { ...data, why: { subject: I(child), verb: 'do', object: thing('homework'), mode: 'must', how: ['first'] } },
  );
}

function allow(sim: Sim, child: Character, parent: Character, data: MoveData): void {
  if (!child.forbidden?.punished) child.forbidden = null;
  if (data.object !== undefined && data.action !== undefined) child.intent = { object: data.object, action: data.action, until: sim.tick + 30 * TICKS_PER_GAME_MINUTE };
  const object = data.object === undefined ? null : sim.world.objects[data.object]!;
  const action = object && data.action ? sim.catalog.find(object.type.id, data.action) : null;
  sim.record('allowed', child, `${parent.name} let ${child.name} ${object && action ? labelOf(object, action) : 'do it'}.`, { person: parent.id });
}

/** Turned down for good: "This is so unfair", and off they go. */
function stormOff(sim: Sim, child: Character, parent: Character, data: MoveData): Move {
  addStress(sim, child, 8);
  const object = data.object === undefined ? null : sim.world.objects[data.object]!;
  const action = object && data.action ? sim.catalog.find(object.type.id, data.action) : null;
  const quote = [...sim.said].reverse().find((u) => u.speaker === parent.id && u.to === child.id);
  const what = object && action ? labelOf(object, action) : 'do it';
  sim.record('forbade', child, `${parent.name} would not let ${child.name} ${what}${quote ? `: "${quote.text}"` : '.'}`, {
    person: parent.id,
    thought: { act: 'Refuse', content: { subject: I(parent), verb: 'allow', object: I(child), mode: 'is-not', time: 'past' } },
  });
  const desk = homeworkPlace(sim, child);
  // With nothing else for it, the homework may get done after all, in a sulk.
  if (desk && child.attributes.willpower >= 3) child.intent = { object: desk.object.index, action: desk.action.id, until: sim.tick + 90 * TICKS_PER_GAME_MINUTE };
  return done(child, [{ act: 'Complain', kind: 'unfair', tone: 'irritated', content: { subject: thing('this'), verb: 'be', object: thing('unfair'), amount: 75 } }], 'permission.storm', {
    ends: true,
    gesture: '🙄',
  });
}

function makeDeal(sim: Sim, by: Character, to: Character, what: Deal['what'], due: number, object?: number): Deal {
  const deal: Deal = { id: sim.dealCount++, by: by.id, to: to.id, what, made: sim.tick, due };
  if (object !== undefined) deal.object = object;
  sim.deals.push(deal);
  return deal;
}

function promiseRepair(sim: Sim, me: Character, you: Character, object: WorldObject, asked: boolean): Move {
  if (!me.errands.some((e) => e.object === object.index)) me.errands.push({ object: object.index, until: sim.tick + TICKS_PER_DAY });
  if (asked && !sim.deals.some((d) => d.what === 'repair' && d.object === object.index)) makeDeal(sim, me, you, 'repair', sim.tick + TICKS_PER_DAY, object.index);
  const thought: Thought = { act: 'Promise', kind: 'will', content: { subject: I(me), verb: 'repair', object: objectRef(object.type.id, object.index), time: 'future' } };
  return asked ? more(me, [thought], 'fix.promise') : done(me, [thought], 'fix.offered');
}

/** Whether someone owes their homework by a deal still open. */
export function owesHomework(sim: Sim, c: Character): boolean {
  return sim.deals.some((d) => d.by === c.id && d.what === 'homework');
}

/**
 * Once an hour: promises kept and broken (section 8.4). A kept one raises
 * Trust; a broken one is an open wrong, and is remembered the next time.
 */
export function updateDeals(sim: Sim): void {
  for (const deal of [...sim.deals]) {
    const by = sim.characters[deal.by]!;
    const to = sim.characters[deal.to]!;
    const object = deal.object === undefined ? null : sim.world.objects[deal.object]!;
    const kept = deal.what === 'homework' ? by.homework === 'done' : deal.done === true;
    // Mended, or cleaned, by someone else in the meantime: nothing is owed any more.
    const moot = !kept && ((deal.what === 'repair' && (object === null || !object.broken)) || (deal.what === 'hush' && (object === null || object.dirt < 20)));
    if (!kept && !moot && sim.tick < deal.due) continue;
    sim.deals.splice(sim.deals.indexOf(deal), 1);
    if (moot) continue;
    if (deal.what === 'hush') {
      // The price of silence: paid, and nothing more is said; not paid, and a parent hears of it.
      const deed = deal.deed === undefined ? null : deedOf(sim, deal.deed);
      if (kept && deed && !deed.paid.includes(to.id)) deed.paid.push(to.id);
      if (!kept && deal.deed !== undefined) {
        to.tellOn = { deed: deal.deed, until: sim.tick + TICKS_PER_DAY };
        sim.record('told-on', to, `${by.name} did not pay for ${to.name}'s silence. ${to.name} is going to tell.`, { person: by.id });
      }
      continue;
    }
    const relation = to.relations[by.id];
    const what = deal.what === 'homework' ? 'the homework' : `mending ${object ? `the ${lowerFirst(object.type.name)}` : 'it'}`;
    const clause: Clause = { subject: person(by.id), verb: 'promise', object: person(to.id), time: 'past' };
    if (kept) {
      if (relation) relation.trust = Math.min(100, relation.trust + KEPT_TRUST);
      remember(to.recall, { tick: sim.tick, what: 'kept-promise', actor: by.id, target: to.id, where: null, weight: 22, source: 'own', clause: { ...clause, verb: 'keep-promise' }, text: `${by.name} kept a promise to ${to.name}: ${what}.` }, to.id);
      sim.record('deal-kept', by, `${by.name} kept ${by.sex === 'f' ? 'her' : 'his'} word to ${to.name}: ${what}.`, { person: to.id, thought: { act: 'Inform', content: { ...clause, verb: 'keep-promise' } } });
    } else {
      if (relation) relation.trust = Math.max(0, relation.trust - BROKEN_TRUST);
      const text = `${by.name} broke a promise to ${to.name}: ${what}.`;
      wronged(sim, to, by, 'broke-promise', -30, text);
      sim.record('deal-broken', by, text, { person: to.id, thought: { act: 'Accuse', content: { ...clause, verb: 'break-promise' } } });
    }
  }
}

function catchphrase(c: Character): Thought {
  return { act: 'Inform', kind: 'catch', content: { subject: I(c), verb: 'say' } };
}

/** Whether what they are at is the thing their catchphrase belongs to. */
function catchFits(sim: Sim, c: Character): boolean {
  const when = c.speech.catchWhen;
  const task = c.task;
  if (!c.speech.catchphrase || !when || !task || task.phase !== 'doing' || task.object === null) return false;
  const action = sim.catalog.find(sim.world.objects[task.object]!.type.id, task.action);
  return action !== null && (when.includes(action.id) || (action.hobby !== undefined && when.includes(action.hobby)));
}

/** Something to say to nobody (section 8.4, muttering): what is pressing, or what they are set on. */
export function mutter(sim: Sim, c: Character): void {
  if (!sim.lang || c.pose.asleep || c.talk !== null || c.meltdown || (c.saying && c.saying.until > sim.tick)) return;
  if (sim.tick - (c.told.mutter ?? -MUTTER_EVERY) < MUTTER_EVERY || hearers(sim, c).length > 0) return;
  const alarm = NEEDS.find((n) => c.alarms[n]);
  const wish = c.desires.find((d) => d.kind === 'hobby');
  // With something pressing they say so sooner; otherwise only now and then.
  if (sim.rng.next() >= (alarm || c.stress >= 60 ? 0.2 : 0.012)) return;
  let thought: Thought | null = null;
  if (alarm) thought = { act: 'Complain', tone: 'irritated', content: feelsNeed(c, alarm) };
  else if (c.stress >= 60) {
    if (sim.tick - (c.told['mutter.stress'] ?? -TICKS_PER_DAY) < 4 * TICKS_PER_GAME_HOUR) return;
    c.told['mutter.stress'] = sim.tick;
    thought = { act: 'Complain', tone: 'irritated', content: feels(c, 'stress', c.stress) };
  }
  else if (wish && sim.tick - (c.told['mutter.wish'] ?? -TICKS_PER_DAY) >= 8 * TICKS_PER_GAME_HOUR && sim.rng.next() < 0.6) thought = { act: 'Inform', content: { subject: I(c), verb: 'do', object: thing(`vp:${wish.label}`), mode: 'wants' } };
  else if (catchFits(sim, c)) thought = catchphrase(c);
  if (!thought) return;
  if (thought.content.mode === 'wants') c.told['mutter.wish'] = sim.tick;
  c.told.mutter = sim.tick;
  speak(sim, c, [thought]);
}
