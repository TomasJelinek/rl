import { whisper } from '../family/dreams.ts';
import { CHAT, type ActionDef } from '../agent/actions.ts';
import { hasQuirk, tileOf, type Character } from '../agent/character.ts';
import { addStress, react } from '../agent/feelings.ts';
import { addMoodlet } from '../agent/life.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { fill, lowerFirst, the } from '../core/text.ts';
import { confidenceNow, findBelief, subjectOfObject } from '../mind/beliefs.ts';
import { remember } from '../mind/memory.ts';
import { attitudeTo } from '../mind/mind.ts';
import {
  CERTAIN,
  deedCharge,
  deedClause,
  deedOf,
  deedText,
  isSecret,
  learnCulprit,
  lies,
  minds,
  secretsKnown,
  secretsOf,
  thinksDid,
  verdict,
  culpritBelief,
  type Deed,
} from '../mind/secrets.ts';
import { objectRef, person, roomRef, thing, voiceRef, type Clause, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { trouble } from '../talk/conversation.ts';
import { I, affinity, short } from '../talk/moves.ts';
import { clauseOf, hearers, homeworkSubject, speak, stance, takeIn } from '../talk/speech.ts';
import type { Fact } from '../talk/types.ts';
import { itemName, itemSubject, learnPlace, placeText, thinksAt, type Item, type Place } from '../things/items.ts';
import { orderFind, orderGive, orderPut, seek } from '../things/quests.ts';
import type { WorldObject } from '../world/types.ts';
import { sentence, understand, type Meaning, type Question, type Statement, type VoiceToken } from './grammar.ts';

/**
 * The Voice: what the player says, and what comes of it (docs/design.md
 * section 9). A command is obeyed; a statement is believed as far as the
 * Voice is trusted; a question is answered from what they hold to be true,
 * or with a lie; a promise is a deal the player has to keep.
 */

/** Below this they no longer take the Voice at its word (section 9.4). */
export const VOICE_IGNORED = 30;
/** What a kept promise adds to Trust in the Voice, and what a broken one costs. */
export const PROMISE_KEPT = 8;
export const PROMISE_BROKEN = 15;
/** What leaving an appeal unanswered costs, and what answering one is worth. */
const SILENCE = 3;
const ANSWERED = 2;
/** How long a promise stands, and how long the Voice has to deliver once they have done their part. */
const PROMISE_TICKS = TICKS_PER_DAY;
const DELIVER_TICKS = 3 * TICKS_PER_GAME_HOUR;
/** How long after finishing something praise or a scolding still belongs to it. */
export const PRAISE_TICKS = 20 * TICKS_PER_GAME_MINUTE;
/** What one word of praise or blame shifts a habit by, and how far it can go (section 9.7). */
export const HABIT_STEP = 0.06;
export const HABIT_MAX = 0.3;
const APPEAL_TICKS = 45 * TICKS_PER_GAME_MINUTE;
const ERRAND_TICKS = 3 * TICKS_PER_GAME_HOUR;
/** How long a case goes nowhere before they turn to the Voice. */
const STUCK_TICKS = 2 * TICKS_PER_GAME_HOUR;

/** Something the Voice has promised for something done (section 9.6). */
export interface VoicePromise {
  id: number;
  to: number;
  /** What is to be done, at any object of this type. */
  type: string;
  action: string;
  /** The doing of it in words: "taking a shower". */
  doing: string;
  reward: string;
  made: number;
  due: number;
  /** When they did their part, or null. */
  done: number | null;
}

/** A character turning to the Voice (section 9.9). */
export interface Appeal {
  id: number;
  from: number;
  /** Stuck on who did it, torn over a secret, or looking for something that is gone. */
  kind: 'who' | 'torn' | 'where' | 'lost';
  deed?: number;
  /** The parent they would tell. */
  parent?: number;
  object?: number;
  /** The belonging they cannot find. */
  item?: number;
  /** What they said. */
  text: string;
  asked: number;
  until: number;
}

export type Heard = 'believed' | 'knows-better' | 'ignored' | 'opposite';

function awake(c: Character): boolean {
  return !c.pose.asleep;
}

function say(sim: Sim, c: Character, thoughts: Thought[], gesture?: string): string | null {
  if (!sim.lang || !awake(c)) return null;
  return speak(sim, c, thoughts, gesture ? { gesture } : {})?.text ?? null;
}

/** In a mood to take it the wrong way round: "a grumpy one assumes the opposite" (section 9.4). */
function grumpy(c: Character): boolean {
  return c.mood < -15 || c.stress >= 50 || hasQuirk(c, 'abrasive') || hasQuirk(c, 'grudge-holder');
}

// ---------------------------------------------------------------------------
// Tell
// ---------------------------------------------------------------------------

function factOfStatement(statement: Extract<Statement, { what: 'fact' }>, value = statement.value): Fact {
  const subject = subjectOfObject(statement.object);
  if (statement.relation === 'works') return { subject, relation: 'works', value: value ? 'yes' : 'no' };
  if (statement.relation === 'holds') return { subject, relation: 'holds', value: value ? 'food' : 'none' };
  return { subject, relation: `has:${statement.item}`, value: value ? 'yes' : 'no' };
}

function claimText(sim: Sim, statement: Statement): string {
  if (statement.what === 'deed') {
    const deed = deedOf(sim, statement.deed);
    return `${sim.characters[statement.culprit]?.name ?? 'someone'} ${deed ? deedText(sim, deed) : 'did it'}`;
  }
  const name = the(sim.world.objects[statement.object]!.type.name);
  if (statement.relation === 'works') return `${name} ${statement.value ? 'works' : 'is broken'}`;
  if (statement.relation === 'holds') return `${name} ${statement.value ? 'is full' : 'is empty'}`;
  return `there is ${statement.value ? '' : 'no '}${statement.item} in ${name}`;
}

/**
 * The Voice tells a character something about a thing, true or not (section
 * 9.4). They take it at its word as far as they trust it, but not against
 * their own eyes; with Trust gone they do not listen, and a grumpy one
 * assumes the opposite.
 */
export function tellFact(sim: Sim, c: Character, statement: Extract<Statement, { what: 'fact' }>): Heard {
  const object = sim.world.objects[statement.object]!;
  const fact = factOfStatement(statement);
  const claim = claimText(sim, statement);
  let heard: Heard;
  let note = '';
  if (c.voiceTrust < VOICE_IGNORED) {
    heard = 'ignored';
    note = ` ${c.name} does not believe the Voice any more.`;
    if (grumpy(c) && stance(c, fact, sim.tick).kind === 'none' && takeIn(sim, c, factOfStatement(statement, !statement.value), { kind: 'guess' }, 45)) {
      heard = 'opposite';
      note = ` ${c.name} does not believe the Voice any more, and takes it that the opposite is true.`;
    }
  } else {
    const held = stance(c, fact, sim.tick);
    const knowsBetter = held.kind === 'contrary' && held.belief !== null && confidenceNow(held.belief, sim.tick) > c.voiceTrust;
    heard = !knowsBetter && takeIn(sim, c, fact, { kind: 'voice' }, c.voiceTrust) ? 'believed' : 'knows-better';
    if (heard === 'knows-better') note = ` ${c.name} knows better.`;
  }
  sim.record('told', c, `The Voice told ${c.name} that ${claim}.${note}`, { object: object.index });
  return heard;
}

/** The Voice tells a character who did something: a secret revealed, or a lie planted (sections 8.5 and 9.4). */
export function tellDeed(sim: Sim, c: Character, deed: Deed, culprit: Character): Heard {
  let heard: Heard;
  let note = '';
  if (c.voiceTrust < VOICE_IGNORED) {
    heard = 'ignored';
    note = ` ${c.name} does not believe the Voice any more.`;
  } else {
    // Nobody is told by a voice that they did what they know they did not, or talked out of what they saw.
    const believes = culprit !== c && c.id !== deed.by && learnCulprit(sim, c, deed, culprit.id, { kind: 'voice' }, Math.min(CERTAIN - 1, c.voiceTrust));
    heard = believes ? 'believed' : 'knows-better';
    if (!believes) note = ` ${c.name} knows better.`;
  }
  sim.record('told', c, `The Voice told ${c.name} that ${culprit.name} ${deedText(sim, deed)}.${note}`, { person: culprit.id });
  return heard;
}

function tell(sim: Sim, c: Character, statement: Statement): void {
  let heard: Heard;
  let surprise = false;
  if (statement.what === 'deed') {
    const deed = deedOf(sim, statement.deed);
    const culprit = sim.characters[statement.culprit];
    if (!deed || !culprit) return;
    heard = tellDeed(sim, c, deed, culprit);
    surprise = true;
  } else {
    // That a thing works, or that there is food, is what everyone assumes anyway.
    const before = stance(c, factOfStatement(statement), sim.tick).kind;
    heard = tellFact(sim, c, statement);
    surprise = before === 'contrary' || (before === 'none' && (!statement.value || statement.relation === 'has'));
  }
  if (heard === 'believed') say(sim, c, [surprise ? short(c, 'Ask', 'really') : short(c, 'Agree', 'i-see')]);
  else if (heard === 'knows-better') say(sim, c, [short(c, 'Disagree', 'not-true')]);
  else say(sim, c, [short(c, 'Disagree', 'not-believe', 'cold')], '🙄');
}

/**
 * The Voice says where a belonging is, true or not (sections 9.4 and 10.2).
 * Taken at its word unless they have the thing on them, or have just seen
 * otherwise; if they go and it is not there, the Voice is caught out.
 */
export function tellPlace(sim: Sim, c: Character, item: Item, place: Place): Heard {
  let heard: Heard;
  let note = '';
  if (c.voiceTrust < VOICE_IGNORED) {
    heard = 'ignored';
    note = ` ${c.name} does not believe the Voice any more.`;
  } else {
    const has = item.place.at === 'pocket' && item.place.who === c.id;
    const said = place.at === 'pocket' && place.who === c.id;
    heard = has !== said ? 'knows-better' : learnPlace(sim, c, item, place, { kind: 'voice' }, c.voiceTrust) ? 'believed' : 'knows-better';
    if (heard === 'knows-better') note = ` ${c.name} knows better.`;
  }
  sim.record('told', c, `The Voice told ${c.name} that ${itemName(sim, item)} is ${placeText(sim, place)}.${note}`, place.at === 'object' ? { object: place.index } : place.at === 'pocket' ? { person: place.who } : {});
  return heard;
}

// ---------------------------------------------------------------------------
// Ask
// ---------------------------------------------------------------------------

/** Whether they keep the truth from the Voice: when it would cost them, when ashamed, or when they no longer trust it (section 9.5). */
function hides(sim: Sim, c: Character, costly: boolean): boolean {
  if (c.voiceTrust < VOICE_IGNORED) return sim.rng.next() < 0.7;
  if (!costly) return false;
  return c.shame >= 50 || lies(sim, c);
}

interface Answer {
  thoughts: Thought[];
  /** It was said against better knowledge. The log does not say so: the Inspector shows the truth. */
  lie: boolean;
  after?: () => void;
}

function nothing(c: Character, lie = false): Answer {
  return { thoughts: [short(c, 'Agree', 'nothing')], lie };
}

function dunno(c: Character, lie = false): Answer {
  return { thoughts: [short(c, 'Disagree', 'dunno')], lie };
}

/** Someone else to pin it on: whoever they like least among the children, or anyone. */
function scapegoat(sim: Sim, c: Character): Character | null {
  const others = sim.characters.filter((o) => o !== c);
  const young = others.filter((o) => o.stage !== 'adult');
  const pool = young.length > 0 ? young : others;
  return [...pool].sort((a, b) => affinity(c, a) - affinity(c, b))[0] ?? null;
}

/** They say it where others can hear: whoever does, knows now. */
function ownUp(sim: Sim, c: Character, deed: Deed): void {
  const heard = hearers(sim, c).filter((o) => o.id !== deed.by);
  for (const other of heard) learnCulprit(sim, other, deed, c.id, { kind: 'told', by: c.id }, 100);
  sim.record('confessed', c, `${c.name} owned up to the Voice to ${deedText(sim, deed, true)}.${heard.length > 0 ? ` ${heard.map((o) => o.name).join(' and ')} heard it.` : ''}`, {
    thought: { act: 'Confess', content: deedClause(sim, deed) },
  });
}

function answer(sim: Sim, c: Character, question: Question): Answer {
  const tick = sim.tick;
  switch (question.what) {
    case 'who': {
      const deed = deedOf(sim, question.deed);
      if (!deed) return dunno(c);
      if (deed.by === c.id) {
        if (!hides(sim, c, isSecret(sim, deed))) return { thoughts: [{ act: 'Confess', tone: 'ashamed', content: deedClause(sim, deed) }], lie: false, after: () => ownUp(sim, c, deed) };
        const other = scapegoat(sim, c);
        if (other && (hasQuirk(c, 'prankster') || c.personality.kindness < 45)) {
          return { thoughts: [{ act: 'Deny', kind: 'point', content: { subject: I(c), verb: 'say' }, reason: deedClause(sim, deed, other.id) }], lie: true };
        }
        return { thoughts: [{ act: 'Deny', content: { subject: I(c), verb: 'say' } }], lie: true };
      }
      const known = thinksDid(c, deed, tick);
      const culprit = known === null ? undefined : sim.characters[known];
      if (!culprit) return dunno(c);
      // Children do not tell on each other for nothing, not even to the Voice.
      const covering = culprit.id === deed.by && isSecret(sim, deed) && c.stage !== 'adult' && culprit.stage !== 'adult' && affinity(c, culprit) >= 15;
      if (covering && hides(sim, c, true)) return dunno(c, true);
      const source = culpritBelief(c, deed)!.source;
      const thought: Thought = { act: 'Inform', content: deedClause(sim, deed, culprit.id) };
      if (source.kind === 'seen') thought.report = { by: I(c), verb: 'see' };
      else if (source.kind === 'told') thought.report = { by: person(source.by), verb: 'say' };
      else if (source.kind === 'voice') thought.report = { by: voiceRef(), verb: 'say' };
      return { thoughts: [thought], lie: false };
    }
    case 'how': {
      const bad = trouble(c);
      const fine: Clause = { subject: I(c), verb: 'feel', object: thing('gladness'), amount: Math.max(25, Math.min(95, 45 + c.mood * 0.6)) };
      if (bad && hides(sim, c, c.shame >= 30)) return { thoughts: [{ act: 'Inform', kind: 'answer', content: { ...fine, amount: 55 } }], lie: true };
      return { thoughts: [{ act: 'Inform', kind: 'answer', tone: bad ? 'sad' : 'neutral', content: bad ?? fine }], lie: false };
    }
    case 'wrong': {
      const wrong = c.recall.memories.find((m) => m.open && m.actor !== null && m.actor !== c.id && m.clause);
      const bad = trouble(c);
      if (!wrong && !bad) return nothing(c);
      if (hides(sim, c, c.shame >= 30)) return nothing(c, true);
      if (wrong?.clause) return { thoughts: [{ act: 'Complain', tone: 'irritated', content: { ...wrong.clause, time: 'past' } }], lie: false };
      return { thoughts: [{ act: 'Inform', kind: 'answer', tone: 'sad', content: bad! }], lie: false };
    }
    case 'want': {
      const wish = c.desires.find((d) => d.kind === 'hobby');
      const top = c.options[0];
      const phrase = wish ? wish.label : top ? lowerFirst(top.label) : null;
      if (!phrase) return nothing(c);
      if (hides(sim, c, false)) return nothing(c, true);
      return { thoughts: [{ act: 'Inform', content: { subject: I(c), verb: 'do', object: thing(`vp:${phrase}`), mode: 'wants' } }], lie: false };
    }
    case 'doing': {
      const task = c.task;
      const object = task && task.object !== null ? sim.world.objects[task.object]! : null;
      const action = object && task ? sim.catalog.find(object.type.id, task.action) : null;
      if (!object || !action || task!.phase !== 'doing') return nothing(c);
      return { thoughts: [{ act: 'Inform', content: { subject: I(c), verb: 'do', object: thing(`vp:${lowerFirst(fill(action.label, object.type.name))}`), time: 'now' } }], lie: false };
    }
    case 'fear': {
      const fear = c.fears[0];
      if (!fear) return nothing(c);
      // Nobody likes to say it; the young least of all.
      if (hides(sim, c, c.stage === 'teen')) return nothing(c, true);
      return { thoughts: [{ act: 'Inform', tone: 'afraid', content: { subject: I(c), verb: 'do', object: thing(`vp:be afraid of ${fear.label}`) } }], lie: false };
    }
    case 'hiding': {
      const own = secretsOf(sim, c)[0];
      if (own) {
        if (hides(sim, c, true)) return nothing(c, true);
        return { thoughts: [{ act: 'Confess', kind: 'own-up', tone: 'ashamed', content: deedClause(sim, own) }], lie: false, after: () => ownUp(sim, c, own) };
      }
      const known = secretsKnown(sim, c)[0];
      if (known) {
        const culprit = sim.characters[known.by]!;
        if (c.stage !== 'adult' && affinity(c, culprit) >= 15 && hides(sim, c, true)) return nothing(c, true);
        return { thoughts: [{ act: 'Inform', kind: 'gossip', content: deedClause(sim, known, culprit.id) }], lie: false };
      }
      return nothing(c);
    }
    case 'think': {
      const other = sim.characters[question.of];
      if (!other) return dunno(c);
      if (hides(sim, c, false)) return dunno(c, true);
      const about = attitudeTo(sim, c, other);
      const whom = person(other.id);
      const thoughts: Thought[] = [];
      if (about.word === 'devoted') thoughts.push({ act: 'Inform', tone: 'warm', content: { subject: I(c), verb: 'like', object: whom, amount: 90 } });
      else if (about.word === 'warm' || about.word === 'easy') thoughts.push({ act: 'Inform', content: { subject: I(c), verb: 'like', object: whom } });
      else if (about.word === 'cool') thoughts.push({ act: 'Inform', tone: 'cold', content: { subject: I(c), verb: 'like', object: whom, mode: 'is-not' } });
      else thoughts.push({ act: 'Inform', tone: 'angry', content: { subject: I(c), verb: 'hate', object: whom } });
      // And why, if there is something between them.
      const wrong = about.grievance;
      if (wrong?.clause) thoughts.push({ act: 'Accuse', tone: 'irritated', content: { ...wrong.clause, time: 'past' } });
      return { thoughts, lie: false };
    }
    case 'where': {
      const other = sim.characters[question.who];
      if (!other) return dunno(c);
      const now = sim.world.roomAtTile(other.level, Math.floor(other.x), Math.floor(other.y));
      if (now && other.level === c.level && sim.world.sees(c.level, c.x, c.y, other.x, other.y)) {
        return { thoughts: [{ act: 'Inform', content: { subject: person(other.id), verb: 'be-in', object: roomRef(now.id) } }], lie: false };
      }
      const sightings = c.seenAt[other.id] ?? [];
      const last = sightings[sightings.length - 1];
      if (!last || tick - last.tick > 6 * TICKS_PER_GAME_HOUR) return dunno(c);
      return { thoughts: [{ act: 'Inform', content: { subject: person(other.id), verb: 'be-in', object: roomRef(last.room), time: 'past' }, report: { by: I(c), verb: 'see' } }], lie: false };
    }
    case 'where-thing': {
      const item = sim.items[question.item];
      if (!item) return dunno(c);
      const ref = { kind: 'item' as const, id: item.id };
      if (item.place.at === 'pocket' && item.place.who === c.id) {
        // In their own pocket: said freely if it is theirs to carry, kept quiet if they took it.
        const took = sim.deeds.some((d) => d.what === 'took' && d.thing === item.id && d.by === c.id && !d.undone);
        if (took && hides(sim, c, true)) return dunno(c, true);
        return { thoughts: [{ act: 'Inform', content: { subject: I(c), verb: 'have', object: ref } }], lie: false };
      }
      const place = thinksAt(c, item, tick);
      if (place?.at === 'pocket' && place.who !== c.id) return { thoughts: [{ act: 'Inform', content: { subject: person(place.who), verb: 'have', object: ref } }], lie: false };
      if (place?.at === 'object') return { thoughts: [{ act: 'Inform', content: { subject: ref, verb: 'be-in', object: objectRef(sim.world.objects[place.index]!.type.id, place.index) } }], lie: false };
      return dunno(c);
    }
    case 'homework': {
      if (c.homework === 'none') return nothing(c);
      const done = c.homework === 'done';
      const lie = !done && hides(sim, c, true);
      const clause = clauseOf(sim, { subject: homeworkSubject(c.id), relation: 'homework', value: done || lie ? 'done' : 'due' });
      return clause ? { thoughts: [{ act: 'Inform', tone: done || lie ? 'neutral' : 'ashamed', content: clause }], lie } : nothing(c);
    }
  }
}

function questionText(sim: Sim, question: Question): string {
  switch (question.what) {
    case 'who': {
      const deed = deedOf(sim, question.deed);
      return `who ${deed ? deedText(sim, deed) : 'did it'}`;
    }
    case 'how':
      return 'how they are';
    case 'wrong':
      return 'what is wrong';
    case 'want':
      return 'what they want';
    case 'doing':
      return 'what they are doing';
    case 'fear':
      return 'what they are afraid of';
    case 'hiding':
      return 'what they are hiding';
    case 'think':
      return `what they think of ${sim.characters[question.of]?.name ?? 'someone'}`;
    case 'where':
      return `where ${sim.characters[question.who]?.name ?? 'someone'} is`;
    case 'where-thing':
      return `where ${sim.items[question.item] ? itemName(sim, sim.items[question.item]!) : 'it'} is`;
    case 'homework':
      return 'about the homework';
  }
}

function ask(sim: Sim, c: Character, question: Question): void {
  const given = answer(sim, c, question);
  const said = say(sim, c, given.thoughts);
  const what = questionText(sim, question).replace(/\bthey are\b/g, `${c.sex === 'f' ? 'she' : 'he'} is`).replace(/\bthey\b/g, c.sex === 'f' ? 'she' : 'he').replace(/\bwant\b/, 'wants').replace(/\bthink of\b/, 'thinks of');
  sim.record('answered', c, said ? `The Voice asked ${c.name} ${what}. ${c.name}: "${said}"` : `The Voice asked ${c.name} ${what}. ${c.name} said nothing.`, {});
  // What they do about it comes after it is said.
  if (said) given.after?.();
  if (given.lie) sim.liesToVoice++;
}

// ---------------------------------------------------------------------------
// Promise
// ---------------------------------------------------------------------------

function rewardWorth(c: Character, reward: string): number {
  return c.likes.includes(reward) ? 18 : c.hates.includes(reward) ? 4 : 12;
}

/** What a promise by the Voice adds to the pull of an action: the worth of the reward, as far as the Voice is trusted (section 9.6). */
export function promiseBonus(sim: Sim, c: Character, object: WorldObject, action: ActionDef): number {
  let bonus = 0;
  for (const promise of sim.promises) {
    if (promise.to !== c.id || promise.done !== null || promise.type !== object.type.id || promise.action !== action.id) continue;
    bonus = Math.max(bonus, (rewardWorth(c, promise.reward) * c.voiceTrust) / 100);
  }
  return bonus;
}

function promise(sim: Sim, c: Character, object: WorldObject, action: ActionDef, reward: string): void {
  const doing = fill(action.doing, object.type.name);
  // One promise for one thing: a new one takes the place of the old.
  const old = sim.promises.findIndex((p) => p.to === c.id && p.done === null && p.type === object.type.id && p.action === action.id);
  if (old >= 0) sim.promises.splice(old, 1);
  sim.promises.push({ id: sim.promiseCount++, to: c.id, type: object.type.id, action: action.id, doing, reward, made: sim.tick, due: sim.tick + PROMISE_TICKS, done: null });
  const trusts = c.voiceTrust >= VOICE_IGNORED;
  sim.record('promised', c, `The Voice promised ${c.name} ${reward} for ${doing}.${trusts ? '' : ` ${c.name} does not believe a word of it.`}`, { object: object.index });
  if (trusts) say(sim, c, [short(c, 'Agree', 'accept', c.likes.includes(reward) ? 'excited' : 'neutral')]);
  else say(sim, c, [short(c, 'Disagree', 'not-believe', 'cold')], '🙄');
}

/** Where the promised thing can be had, if it is there. */
function delivered(sim: Sim, reward: string): WorldObject | null {
  return sim.world.objects.find((o) => (o.items[reward] ?? 0) > 0) ?? null;
}

/** They have finished something: if the Voice promised something for it, it is the Voice's turn. */
export function voiceDone(sim: Sim, c: Character, object: WorldObject, action: ActionDef): void {
  c.lastDone = { key: `${object.type.id}.${action.id}`, doing: fill(action.doing, object.type.name), tick: sim.tick, judged: false };
  for (const promise of sim.promises) {
    if (promise.to !== c.id || promise.done !== null || promise.type !== object.type.id || promise.action !== action.id) continue;
    promise.done = sim.tick;
  }
  settlePromises(sim);
}

function settlePromises(sim: Sim): void {
  for (const promise of [...sim.promises]) {
    const c = sim.characters[promise.to]!;
    if (promise.done === null) {
      // Never done: nothing is owed either way.
      if (sim.tick >= promise.due) sim.promises.splice(sim.promises.indexOf(promise), 1);
      continue;
    }
    const store = delivered(sim, promise.reward);
    if (!store && sim.tick - promise.done < DELIVER_TICKS) continue;
    sim.promises.splice(sim.promises.indexOf(promise), 1);
    const clause: Clause = { subject: voiceRef(), verb: store ? 'keep-promise' : 'break-promise', object: person(c.id), time: 'past' };
    if (store) {
      c.voiceTrust = Math.min(100, c.voiceTrust + PROMISE_KEPT);
      const text = `The Voice kept its promise to ${c.name}: there is ${promise.reward} in ${the(store.type.name)}.`;
      remember(c.recall, { tick: sim.tick, what: 'voice-kept', actor: null, target: c.id, where: null, weight: 22, source: 'own', by: 'voice', clause, text }, c.id);
      // What the Voice broke before is made up for.
      for (const m of c.recall.memories) {
        if (m.what === 'voice-broke' && m.open) {
          m.open = false;
          m.settled = 'made-up';
        }
      }
      // They take it that it is there: their own conclusion, so if someone else gets to it first that is not the Voice's lie.
      takeIn(sim, c, { subject: subjectOfObject(store.index), relation: `has:${promise.reward}`, value: 'yes' }, { kind: 'guess' }, 90);
      addMoodlet(sim, c, { id: 'voice-kept', label: 'the Voice kept its word', value: 4, hours: 3 });
      react(sim, c, '😊');
      sim.record('promise-kept', c, text, { object: store.index, thought: { act: 'Inform', content: clause } });
    } else {
      c.voiceTrust = Math.max(0, c.voiceTrust - PROMISE_BROKEN);
      const text = `The Voice broke its promise to ${c.name}: no ${promise.reward} for ${promise.doing}.`;
      remember(c.recall, { tick: sim.tick, what: 'voice-broke', actor: null, target: c.id, where: null, weight: -30, source: 'own', by: 'voice', clause, text, open: true }, c.id);
      addStress(sim, c, 8);
      addMoodlet(sim, c, { id: 'voice-broke', label: 'the Voice broke its word', value: -6, hours: 6 });
      sim.record('promise-broken', c, text, { thought: { act: 'Accuse', content: clause } });
      say(sim, c, [{ act: 'Accuse', tone: 'angry', content: { subject: voiceRef(), verb: 'lie', time: 'past' } }], '😠');
    }
  }
}

// ---------------------------------------------------------------------------
// Praise and scold
// ---------------------------------------------------------------------------

/** How much more or less they do something for what the Voice said of it before. */
export function habitOf(c: Character, key: string): number {
  return c.habits[key] ?? 0;
}

/** Whether there is something just finished that a word of praise or blame would be for. */
export function canJudge(sim: Sim, c: Character): boolean {
  return c.lastDone !== null && !c.lastDone.judged && sim.tick - c.lastDone.tick <= PRAISE_TICKS && !c.meltdown && awake(c);
}

/** Praise or a scolding for what they have just done: it shifts the habit a little (section 9.7). */
export function judge(sim: Sim, c: Character, praise: boolean): void {
  const last = c.lastDone;
  if (!last || !canJudge(sim, c)) return;
  last.judged = true;
  const habit = Math.max(-HABIT_MAX, Math.min(HABIT_MAX, habitOf(c, last.key) + (praise ? HABIT_STEP : -HABIT_STEP)));
  if (Math.abs(habit) < 1e-9) delete c.habits[last.key];
  else c.habits[last.key] = habit;
  if (praise) {
    // Praise from a Voice they do not trust means nothing to them.
    if (c.voiceTrust >= VOICE_IGNORED) {
      addMoodlet(sim, c, { id: 'praised', label: 'was praised by the Voice', value: 3, hours: 2 });
      react(sim, c, '😊');
    }
    sim.record('praised', c, `The Voice praised ${c.name} for ${last.doing}.`, {});
  } else {
    addStress(sim, c, 4);
    react(sim, c, '😞');
    sim.record('scolded', c, `The Voice scolded ${c.name} for ${last.doing}.`, {});
  }
}

// ---------------------------------------------------------------------------
// Appeals
// ---------------------------------------------------------------------------

function open(sim: Sim, c: Character, appeal: Omit<Appeal, 'id' | 'text' | 'asked' | 'until'>, thought: Thought, fallback: string): void {
  const said = say(sim, c, [thought], '🙏');
  const made: Appeal = { ...appeal, id: sim.appealCount++, text: said ?? fallback, asked: sim.tick, until: sim.tick + APPEAL_TICKS };
  sim.appeals.push(made);
  sim.record('appeal', c, `${c.name} asks the Voice: "${made.text}"`, { ...(appeal.object !== undefined ? { object: appeal.object } : {}) });
}

function mayAppeal(sim: Sim, c: Character): boolean {
  return awake(c) && !c.away && !c.meltdown && c.talk === null && c.voiceTrust >= VOICE_IGNORED && !sim.appeals.some((a) => a.from === c.id) && sim.appeals.length < 2;
}

/** The thing they came for is gone: the Voice put it out of sight (section 9.8). They ask where it is. */
export function findGone(sim: Sim, c: Character, object: WorldObject): void {
  const name = the(object.type.name);
  takeIn(sim, c, { subject: subjectOfObject(object.index), relation: 'there', value: 'no' }, { kind: 'seen' }, 100);
  addMoodlet(sim, c, { id: 'let-down', label: '', value: -4, hours: 1 }, `could not find ${name}`);
  react(sim, c, '❓');
  sim.record('found', c, `${c.name} cannot find ${name}.`, { object: object.index });
  if (!mayAppeal(sim, c)) return;
  const thought: Thought = { act: 'Ask', kind: 'voice-where', tone: 'irritated', content: { subject: I(c), verb: 'find', object: objectRef(object.type.id, object.index), mode: 'cannot' } };
  open(sim, c, { from: c.id, kind: 'where', object: object.index }, thought, `Voice, where ${object.type.name.endsWith('s') ? 'are' : 'is'} ${name}?`);
}

/** "Voice, where are my keys?": they have looked everywhere (sections 6.2 and 9.9). */
export function lostAppeal(sim: Sim, c: Character, item: Item): void {
  if (!mayAppeal(sim, c)) return;
  const thought: Thought = { act: 'Ask', kind: 'voice-where', tone: 'irritated', content: { subject: I(c), verb: 'find', object: { kind: 'item', id: item.id }, mode: 'cannot' } };
  open(sim, c, { from: c.id, kind: 'lost', item: item.id }, thought, `Voice, where is ${item.owner === c.id ? `my ${item.noun}` : itemName(sim, item)}?`);
}

/** What the player can answer to an appeal. Not answering is always one more choice. */
export function appealChoices(sim: Sim, appeal: Appeal): string[] {
  const c = sim.characters[appeal.from]!;
  const others = sim.characters.filter((o) => o !== c);
  if (appeal.kind === 'who') return others.map((o) => `It was ${o.name}`);
  if (appeal.kind === 'torn') return ['Tell', 'Keep the secret'];
  if (appeal.kind === 'lost') {
    const item = sim.items[appeal.item!];
    // Where it is, and who has it: any of them can be said, true or not.
    return [...(item && item.place.at !== 'pocket' ? [`It is ${placeText(sim, item.place)}`] : []), ...others.map((o) => `${o.name} has it`)];
  }
  return ['It is back where it was', ...others.map((o) => `${o.name} took it`)];
}

/** The Voice answers an appeal: truthfully or not. */
export function answerAppeal(sim: Sim, id: number, choice: number): void {
  const at = sim.appeals.findIndex((a) => a.id === id);
  const appeal = sim.appeals[at];
  if (!appeal || choice < 0 || choice >= appealChoices(sim, appeal).length) return;
  sim.appeals.splice(at, 1);
  const c = sim.characters[appeal.from]!;
  const others = sim.characters.filter((o) => o !== c);
  c.voiceTrust = Math.min(100, c.voiceTrust + ANSWERED);
  if (appeal.kind === 'who') {
    const deed = deedOf(sim, appeal.deed!);
    const culprit = others[choice];
    if (!deed || !culprit) return;
    const heard = tellDeed(sim, c, deed, culprit);
    say(sim, c, [heard === 'believed' ? short(c, 'Agree', 'i-see') : short(c, 'Disagree', 'not-believe')]);
  } else if (appeal.kind === 'lost') {
    const item = sim.items[appeal.item!];
    if (!item) return;
    const elsewhere = item.place.at !== 'pocket';
    const place: Place | null = elsewhere && choice === 0 ? item.place : others[choice - (elsewhere ? 1 : 0)] ? { at: 'pocket', who: others[choice - (elsewhere ? 1 : 0)]!.id } : null;
    if (!place) return;
    const trusts = c.voiceTrust >= VOICE_IGNORED;
    sim.record('told', c, `The Voice told ${c.name} that ${itemName(sim, item)} is ${placeText(sim, place)}.${trusts ? '' : ` ${c.name} does not believe the Voice any more.`}`, {});
    if (!trusts) {
      say(sim, c, [short(c, 'Disagree', 'not-believe', 'cold')], '🙄');
      return;
    }
    learnPlace(sim, c, item, place, { kind: 'voice' }, c.voiceTrust);
    say(sim, c, [short(c, 'Agree', 'i-see')]);
    // And off they go to look.
    if (c.quest === null) seek(sim, c, item);
  } else if (appeal.kind === 'torn') {
    const deed = deedOf(sim, appeal.deed!);
    if (!deed) return;
    const culprit = sim.characters[deed.by]!;
    if (choice === 0) {
      c.tellOn = { deed: deed.id, until: sim.tick + TICKS_PER_DAY };
      sim.record('told', c, `The Voice told ${c.name} to tell. ${c.name} is going to tell on ${culprit.name}.`, { person: culprit.id });
    } else {
      // Their silence is settled: they will not tell, and will not ask a price for it either.
      if (!deed.paid.includes(c.id)) deed.paid.push(c.id);
      if (!deed.priced.includes(c.id)) deed.priced.push(c.id);
      sim.record('told', c, `The Voice told ${c.name} to keep ${culprit.name}'s secret.`, { person: culprit.id });
    }
    say(sim, c, [short(c, 'Agree', 'accept')]);
  } else {
    const object = sim.world.objects[appeal.object!]!;
    const name = the(object.type.name);
    if (choice === 0) {
      setHidden(sim, object, false);
      sim.record('told', c, `The Voice told ${c.name} that ${name} is back where it was.`, { object: object.index });
      say(sim, c, [short(c, 'Thank', 'thanks')]);
    } else {
      const blamed = others[choice - 1]!;
      const text = `The Voice told ${c.name} that ${blamed.name} took ${name}.`;
      sim.record('told', c, text, { person: blamed.id, object: object.index });
      // Taken at its word, that is something to hold against them.
      remember(
        c.recall,
        { tick: sim.tick, what: 'took', actor: blamed.id, target: c.id, where: null, weight: -24, source: 'told', by: 'voice', text: `${blamed.name} took ${name}, the Voice said.`, open: true, clause: { subject: person(blamed.id), verb: 'take', object: objectRef(object.type.id, object.index), time: 'past' } },
        c.id,
      );
      say(sim, c, [short(c, 'Ask', 'really', 'angry')], '😠');
    }
  }
}

/** Puts a small thing out of sight, or back (section 9.8). Whoever is using it is left standing. */
export function setHidden(sim: Sim, object: WorldObject, hidden: boolean): void {
  if (!object.type.small || object.hidden === hidden) return;
  object.hidden = hidden;
  if (hidden) return;
  // Back where it was: nobody goes on thinking it is gone, and nobody need ask any more.
  const subject = subjectOfObject(object.index);
  for (const c of sim.characters) c.beliefs = c.beliefs.filter((b) => !(b.subject === subject && b.relation === 'there'));
  withdraw(sim);
}

/** Whether there is still something to answer: the thing is still gone, the case still open, the secret still kept. */
function stands(sim: Sim, appeal: Appeal): boolean {
  const c = sim.characters[appeal.from]!;
  // Gone to work: the question went with them.
  if (c.away) return false;
  if (appeal.kind === 'where') return sim.world.objects[appeal.object!]?.hidden === true;
  if (appeal.kind === 'lost') {
    const item = sim.items[appeal.item!];
    return item !== undefined && !(item.place.at === 'pocket' && item.place.who === c.id) && c.quest?.kind !== 'find';
  }
  const deed = deedOf(sim, appeal.deed!);
  if (!deed) return false;
  if (appeal.kind === 'who') return c.cases.some((k) => k.deed === deed.id) && thinksDid(c, deed, sim.tick) !== deed.by;
  const parent = sim.characters[appeal.parent!];
  return parent !== undefined && thinksDid(parent, deed, sim.tick) !== deed.by;
}

/** Takes back the appeals that have answered themselves. Nothing is held against the Voice for those. */
function withdraw(sim: Sim): void {
  for (const appeal of [...sim.appeals]) if (!stands(sim, appeal)) sim.appeals.splice(sim.appeals.indexOf(appeal), 1);
}

/** "Voice, who broke the vase?": a case that goes nowhere. */
function stuck(sim: Sim, c: Character): void {
  for (const k of c.cases) {
    if (k.appealed || sim.tick - k.since < STUCK_TICKS) continue;
    const deed = deedOf(sim, k.deed);
    if (!deed || verdict(sim, c, k) !== null || !mayAppeal(sim, c)) continue;
    k.appealed = true;
    const thought: Thought = { act: 'Ask', kind: 'voice-who', tone: 'irritated', content: { ...deedCharge(sim, deed, deed.by), subject: thing('who') } };
    open(sim, c, { from: c.id, kind: 'who', deed: deed.id }, thought, `Voice, who ${deedText(sim, deed)}?`);
    return;
  }
}

/** "Should I tell Mom, or keep Ema's secret?": a child who knows what a brother or sister did. */
function torn(sim: Sim, c: Character): void {
  if (c.stage === 'adult' || c.tellOn || !mayAppeal(sim, c)) return;
  for (const deed of secretsKnown(sim, c)) {
    const culprit = sim.characters[deed.by]!;
    const key = `appeal:torn:${deed.id}`;
    if (culprit.stage === 'adult' || c.told[key] !== undefined || deed.paid.includes(c.id) || sim.deals.some((d) => d.what === 'hush' && d.deed === deed.id && d.to === c.id)) continue;
    // The parent who is asking around about it, before one who would only mind.
    const parents = sim.characters.filter((o) => o.stage === 'adult' && minds(sim, o, deed) && thinksDid(o, deed, sim.tick) !== deed.by);
    const parent = parents.find((o) => o.cases.some((k) => k.deed === deed.id)) ?? parents[0];
    if (!parent || sim.rng.next() >= 0.25) continue;
    c.told[key] = sim.tick;
    const thought: Thought = { act: 'Ask', kind: 'voice-torn', content: { subject: I(c), verb: 'tell', object: person(parent.id) }, reason: deedClause(sim, deed, culprit.id) };
    open(sim, c, { from: c.id, kind: 'torn', deed: deed.id, parent: parent.id }, thought, `Voice, should I tell ${parent.name}, or keep ${culprit.name}'s secret?`);
    return;
  }
}

/** Once a game minute: appeals nobody answered, promises come due, and people with something to ask. */
export function updateVoice(sim: Sim): void {
  withdraw(sim);
  for (const appeal of [...sim.appeals]) {
    if (sim.tick < appeal.until) continue;
    sim.appeals.splice(sim.appeals.indexOf(appeal), 1);
    const c = sim.characters[appeal.from]!;
    // Silence costs a little Trust (section 9.9).
    c.voiceTrust = Math.max(0, c.voiceTrust - SILENCE);
    sim.record('appeal-ignored', c, `The Voice did not answer ${c.name}.`, {});
  }
  for (const c of sim.characters) if (c.errand && sim.tick >= c.errand.until) c.errand = null;
  if (sim.tick % (10 * TICKS_PER_GAME_MINUTE) !== 0) return;
  settlePromises(sim);
  if (!sim.autonomy) return;
  for (const c of sim.characters) {
    stuck(sim, c);
    if (sim.tick % TICKS_PER_GAME_HOUR === 0) torn(sim, c);
  }
}

// ---------------------------------------------------------------------------
// What a sentence does
// ---------------------------------------------------------------------------

/** What the errand they were sent on is, as something to say: used by the conversation once they get there. */
export function errandFact(statement: Extract<Statement, { what: 'fact' }>): Fact {
  return factOfStatement(statement);
}

function sendTo(sim: Sim, c: Character, to: Character, statement: Statement | null): void {
  c.errand = { id: sim.errandCount++, to: to.id, statement, until: sim.tick + ERRAND_TICKS };
  const went = sim.orderTo(c, to, CHAT.id);
  if (!went.ok) {
    c.errand = null;
    return;
  }
  say(sim, c, [short(c, went.unwelcome ? 'Disagree' : 'Agree', went.unwelcome ? 'have-to' : 'accept')]);
}

/**
 * The Voice says a sentence to a character (section 9.2). What the chips
 * mean is worked out here again, from the same grammar that offered them.
 */
export function voiceSays(sim: Sim, c: Character, tokens: readonly VoiceToken[]): Meaning | null {
  const meaning = understand(sim, c, tokens);
  if (!meaning) return null;
  const kind = meaning.kind === 'tell' ? 'tell' : meaning.kind === 'ask' ? 'ask' : meaning.kind === 'promise' ? 'promise' : 'command';
  sim.record('voice', c, `The Voice, to ${c.name}: "${sentence(sim, tokens, kind)}"`, {});
  if (c.meltdown) {
    sim.record('refused', c, `${c.name} is in no state to listen.`, {});
    return meaning;
  }
  const ordered = (done: { ok: boolean; unwelcome: boolean }): void => {
    if (done.ok) say(sim, c, [short(c, done.unwelcome ? 'Disagree' : 'Agree', done.unwelcome ? 'have-to' : 'accept', done.unwelcome ? 'irritated' : 'neutral')]);
  };
  switch (meaning.kind) {
    case 'do':
      ordered(sim.order(c, sim.world.objects[meaning.object]!, meaning.action));
      return meaning;
    case 'do-to':
      ordered(sim.orderTo(c, sim.characters[meaning.target]!, meaning.action));
      return meaning;
    case 'go': {
      let tiles = meaning.object !== undefined ? sim.world.objects[meaning.object]!.useTiles : [];
      const room = meaning.room === undefined ? undefined : sim.world.rooms.find((r) => r.id === meaning.room);
      if (room) tiles = sim.world.walkableTilesIn(room);
      if (meaning.person !== undefined) {
        const at = tileOf(sim.characters[meaning.person]!);
        tiles = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ level: at.level, x: at.x + dx, y: at.y + dy }))).filter((t) => (t.x !== at.x || t.y !== at.y) && sim.world.isWalkable(t.level, t.x, t.y));
      }
      const went = sim.sendTo(c, tiles);
      if (!went) sim.record('refused', c, `${c.name} cannot go there: there is no way there.`, {});
      ordered({ ok: went, unwelcome: false });
      return meaning;
    }
    case 'mock':
      sendTo(sim, c, sim.characters[meaning.target]!, null);
      return meaning;
    case 'give':
    case 'put':
    case 'fetch': {
      const item = sim.items[meaning.item]!;
      const went = meaning.kind === 'give' ? orderGive(sim, c, item, sim.characters[meaning.to]!) : meaning.kind === 'put' ? orderPut(sim, c, item, sim.world.objects[meaning.object]!) : orderFind(sim, c, item, meaning.take);
      if (!went) sim.record('refused', c, `${c.name} cannot do that just now.`, {});
      ordered({ ok: went, unwelcome: false });
      return meaning;
    }
    case 'pass-on':
      sendTo(sim, c, sim.characters[meaning.to]!, meaning.statement);
      return meaning;
  }
  // The rest is for their ears: asleep, they hear none of it.
  if (!awake(c)) {
    // A statement whispered to a sleeper goes into the dream (section 7.1).
    if (sim.life && meaning.kind === 'tell') whisper(sim, c, meaning.statement);
    else sim.record('refused', c, `${c.name} is asleep and did not hear.`, {});
    return meaning;
  }
  switch (meaning.kind) {
    case 'tell':
      tell(sim, c, meaning.statement);
      break;
    case 'tell-place': {
      const item = sim.items[meaning.item]!;
      const place: Place = meaning.object !== undefined ? { at: 'object', index: meaning.object } : { at: 'pocket', who: meaning.person! };
      const before = thinksAt(c, item, sim.tick);
      const heard = tellPlace(sim, c, item, place);
      if (heard === 'believed') say(sim, c, [before && placeText(sim, before) === placeText(sim, place) ? short(c, 'Agree', 'know') : short(c, 'Ask', 'really')]);
      else if (heard === 'knows-better') say(sim, c, [short(c, 'Disagree', 'not-true')]);
      else say(sim, c, [short(c, 'Disagree', 'not-believe', 'cold')], '🙄');
      break;
    }
    case 'ask':
      ask(sim, c, meaning.question);
      break;
    case 'promise': {
      const object = sim.world.objects[meaning.object]!;
      const action = sim.catalog.find(object.type.id, meaning.action);
      if (action) promise(sim, c, object, action, meaning.reward);
      break;
    }
  }
  return meaning;
}

/** How a sentence will be taken, for the line under the Voice bar: "Tom will believe this." */
export function preview(sim: Sim, c: Character, tokens: readonly VoiceToken[]): string {
  const meaning = understand(sim, c, tokens);
  if (!meaning) return '';
  if (c.meltdown) return `${c.name} is in no state to listen.`;
  const trusts = c.voiceTrust >= VOICE_IGNORED;
  switch (meaning.kind) {
    case 'do': {
      const object = sim.world.objects[meaning.object]!;
      const action = sim.catalog.find(object.type.id, meaning.action);
      if (!action) return '';
      const what = lowerFirst(fill(action.label, object.type.name));
      const why = sim.whyNotOrder(c, object, action.id);
      if (why) return `${c.name} cannot ${what}: ${why}.`;
      const liking = sim.likes(c, object, action);
      return liking === 'dreads' ? `${c.name} dreads this, and will do it.` : liking === 'hates' ? `${c.name} will hate this, and will do it.` : `${c.name} will not mind.`;
    }
    case 'do-to': {
      const other = sim.characters[meaning.target]!;
      if (other.pose.asleep) return `${other.name} is asleep.`;
      return sim.likesTo(c, other, meaning.action) ? `${c.name} will not mind.` : `${c.name} will hate this, and will do it.`;
    }
    case 'go':
      return `${c.name} will go there.`;
    case 'give': {
      const to = sim.characters[meaning.to]!;
      return to.pose.asleep ? `${to.name} is asleep: ${c.name} will not wake ${to.sex === 'f' ? 'her' : 'him'} for it.` : `${c.name} will take it to ${to.name}.`;
    }
    case 'put': {
      const object = sim.world.objects[meaning.object]!;
      return object.type.lock && !c.keys.includes(object.type.lock) ? `${the(object.type.name)} is locked, and ${c.name} has no key to it.`.replace(/^t/, 'T') : `${c.name} will put it there.`;
    }
    case 'fetch': {
      const item = sim.items[meaning.item]!;
      const place = thinksAt(c, item, sim.tick);
      if (!place) return `${c.name} has no idea where it is, and will ask around and search.`;
      const holder = place.at === 'pocket' ? sim.characters[place.who] : undefined;
      if (holder) return holder.pose.asleep && meaning.take ? `${c.name} thinks ${holder.name} has it, and will try ${holder.sex === 'f' ? 'her' : 'his'} pocket while ${holder.sex === 'f' ? 'she' : 'he'} sleeps.` : `${c.name} thinks ${holder.name} has it, and will ask.`;
      return `${c.name} thinks it is ${placeText(sim, place)}, and will look there first.`;
    }
    case 'tell-place': {
      if (!awake(c)) return `${c.name} is asleep and will not hear.`;
      if (!trusts) return `${c.name} no longer believes the Voice.`;
      const item = sim.items[meaning.item]!;
      const has = item.place.at === 'pocket' && item.place.who === c.id;
      if (has || meaning.person === c.id) return `${c.name} knows better.`;
      const place = thinksAt(c, item, sim.tick);
      const same = place !== null && (place.at === 'object' ? place.index === meaning.object : place.at === 'pocket' && place.who === meaning.person);
      if (same) return `${c.name} knows that already.`;
      const held = findBelief(c.beliefs, itemSubject(item.id), 'at');
      return held && held.object !== 'gone' && confidenceNow(held, sim.tick) > c.voiceTrust ? `${c.name} knows better.` : `${c.name} will believe this.`;
    }
    case 'mock':
      if (sim.characters[meaning.target]!.pose.asleep) return `${sim.characters[meaning.target]!.name} is asleep.`;
      return `${c.name} will go and make a joke at ${sim.characters[meaning.target]!.name}'s expense.`;
    case 'pass-on':
      if (sim.characters[meaning.to]!.pose.asleep) return `${sim.characters[meaning.to]!.name} is asleep.`;
      return `${c.name} will go and tell ${sim.characters[meaning.to]!.name}, who will believe it as far as ${sim.characters[meaning.to]!.sex === 'f' ? 'she' : 'he'} trusts ${c.name}.`;
    case 'tell': {
      if (!awake(c)) return `${c.name} is asleep and will not hear.`;
      if (!trusts) return grumpy(c) ? `${c.name} no longer believes the Voice, and may assume the opposite.` : `${c.name} no longer believes the Voice.`;
      const statement = meaning.statement;
      if (statement.what === 'deed') {
        const deed = deedOf(sim, statement.deed);
        if (!deed) return '';
        if (statement.culprit === c.id || deed.by === c.id) return `${c.name} knows better.`;
        const held = culpritBelief(c, deed);
        if (held && Number(held.object) !== statement.culprit && held.confidence > Math.min(CERTAIN - 1, c.voiceTrust)) return `${c.name} knows better.`;
        return `${c.name} will believe this.`;
      }
      const held = stance(c, factOfStatement(statement), sim.tick);
      if (held.kind === 'same') return `${c.name} knows that already.`;
      if (held.kind === 'contrary' && held.belief && confidenceNow(held.belief, sim.tick) > c.voiceTrust) return `${c.name} knows better.`;
      return `${c.name} will believe this.`;
    }
    case 'ask':
      if (!awake(c)) return `${c.name} is asleep and will not hear.`;
      return trusts ? `${c.name} will answer, truthfully or not.` : `${c.name} does not trust the Voice, and may not say.`;
    case 'promise':
      if (!awake(c)) return `${c.name} is asleep and will not hear.`;
      return trusts ? `${c.name} will take the Voice at its word. Then it is up to you to deliver.` : `${c.name} will not believe it.`;
  }
}
