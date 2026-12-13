/**
 * Dreams (docs/design.md section 7.1): a sleeper's night mixes two or three
 * things from the day, their fears and their wishes, and swaps who did
 * what. Most of it is gone by breakfast; what stays is a story for the
 * table. Some of it is said aloud in the night, and a sentence the Voice
 * whispers to a sleeper becomes part of the dream.
 */
import type { Character } from '../agent/character.ts';
import { addStress, react, witnesses } from '../agent/feelings.ts';
import { addMoodlet } from '../agent/life.ts';
import { clampNeed } from '../agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { learn, subjectOfObject } from '../mind/beliefs.ts';
import { remember } from '../mind/memory.ts';
import { deedClause, deedOf, learnCulprit, secretsOf } from '../mind/secrets.ts';
import { objectRef, person, roomRef, type Clause, type Ref, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { realise } from '../talk/realise.ts';
import { clauseOf, speak, takeIn } from '../talk/speech.ts';
import type { Statement } from '../voice/grammar.ts';

export interface Dream {
  /** The dream as it would be told: one thought, two things joined by "and". */
  thought: Thought;
  /** The same in words, for the Inspector and the Chronicle. */
  text: string;
  icon: string;
  kind: 'nightmare' | 'good' | 'odd';
  vivid: boolean;
  tick: number;
  /** What the Voice whispered into it, if anything. */
  whisper: Statement | null;
  /** Kept on waking: a story for breakfast, until this tick. */
  tellUntil: number;
}

/** The confidence of what was only dreamt. */
export const DREAMT = 30;

function night(sim: Sim): number {
  // The night belongs to the day it started in: the day of the ticks runs from six to six.
  return Math.floor(sim.tick / TICKS_PER_DAY);
}

function wordsOf(sim: Sim, c: Character, thought: Thought): string {
  if (!sim.lang) return '';
  const said = realise(sim, sim.lang, c, [thought], { listener: null }, sim.wordRng);
  return said ? said.sentences.join(' ') : '';
}

function statementClause(sim: Sim, statement: Statement): Clause | null {
  if (statement.what === 'deed') {
    const deed = deedOf(sim, statement.deed);
    return deed ? deedClause(sim, deed, statement.culprit) : null;
  }
  const subject = subjectOfObject(statement.object);
  if (statement.relation === 'works') return clauseOf(sim, { subject, relation: 'works', value: statement.value ? 'yes' : 'no' });
  if (statement.relation === 'holds') return clauseOf(sim, { subject, relation: 'holds', value: statement.value ? 'food' : 'none' });
  return clauseOf(sim, { subject, relation: `has:${statement.item}`, value: statement.value ? 'yes' : 'no' });
}

/** Builds tonight's dream out of what is on their mind. */
function makeDream(sim: Sim, c: Character, whisper: Statement | null): Dream {
  const rng = sim.rng;
  const me = person(c.id);
  const since = sim.tick - TICKS_PER_DAY;
  const day = c.recall.memories.filter((m) => m.tick >= since).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight) || b.tick - a.tick);
  // Who and what was in the day.
  const people: Ref[] = [];
  const things: Ref[] = [];
  for (const memory of day.slice(0, 6)) {
    for (const id of [memory.actor, memory.target]) if (id !== null && id !== c.id && !people.some((p) => p.kind === 'person' && p.id === id)) people.push(person(id));
    const object = memory.clause?.object;
    if (object?.kind === 'object' && !things.some((t) => t.kind === 'object' && t.type === object.type)) things.push(objectRef(object.type));
  }
  for (const other of sim.characters) if (other !== c && people.length < 2 && !people.some((p) => p.kind === 'person' && p.id === other.id)) people.push(person(other.id));
  // What they used today, and what stands about.
  const used = Object.keys(c.recent)
    .map((key) => key.split('.')[0]!)
    .filter((type) => sim.world.objects.some((o) => o.type.id === type));
  for (const type of used) if (things.length < 4 && !things.some((t) => t.kind === 'object' && t.type === type)) things.push(objectRef(type));
  if (things.length < 2) for (const type of ['fridge', 'sofa', 'bathtub', 'tv']) if (sim.world.objects.some((o) => o.type.id === type)) things.push(objectRef(type));
  const fear = c.fears[0];
  const feared: Ref | null = fear?.room ? roomRef(fear.room) : null;

  const pick = <T>(list: readonly T[]): T => list[rng.int(list.length)]!;
  const someone = people.length > 0 ? pick(people) : me;
  const thing = things.length > 0 ? pick(things) : objectRef('bed');
  const other = things.filter((t) => t !== thing);
  const thing2 = other.length > 0 ? pick(other) : thing;

  const roll = rng.next();
  const nightmare = (feared !== null && roll < 0.35) || (c.stress >= 50 && roll < 0.5) || roll < 0.12;
  const good = !nightmare && (c.mood >= 30 ? roll > 0.5 : roll > 0.85);
  // Who did what is swapped about: things chase people, people eat furniture.
  let first: Clause;
  if (nightmare) first = { subject: feared ?? thing, verb: 'chase', object: me, time: 'past' };
  else if (good) first = { subject: me, verb: 'hug', object: thing, time: 'past' };
  else first = pick<Clause>([
    { subject: thing, verb: 'chase', object: someone, time: 'past' },
    { subject: me, verb: 'eat', object: thing, time: 'past' },
    { subject: thing, verb: 'hug', object: me, time: 'past' },
  ]);
  const told = whisper ? statementClause(sim, whisper) : null;
  const second: Clause = told ?? pick<Clause>([
    { subject: someone, verb: 'eat', object: thing2, time: 'past' },
    { subject: someone, verb: 'hide', object: thing2, time: 'past' },
    { subject: thing2, verb: 'hug', object: someone, time: 'past' },
    { subject: someone, verb: 'break', object: thing2, time: 'past' },
  ]);
  const thought: Thought = { act: 'Inform', kind: 'dream', content: first, reason: second, link: 'and', tone: nightmare ? 'afraid' : 'playful' };
  const vivid = whisper !== null || nightmare || rng.next() < 0.3;
  return { thought, text: wordsOf(sim, c, thought), icon: nightmare ? '😱' : good ? '😊' : '💭', kind: nightmare ? 'nightmare' : good ? 'good' : 'odd', vivid, tick: sim.tick, whisper, tellUntil: 0 };
}

/** How far talk in one's sleep carries, in tiles. */
const NIGHT_EARSHOT = 6;

/** A piece of the dream said aloud, or a secret. Whoever hears it now knows (section 7.1). */
function sleepTalk(sim: Sim, c: Character, dream: Dream): void {
  const secrets = secretsOf(sim, c);
  if (sim.rng.next() >= (secrets.length > 0 ? 0.3 : 0.12)) return;
  const deed = secrets.length > 0 && sim.rng.next() < 0.6 ? secrets[0]! : null;
  const content = deed ? deedClause(sim, deed) : dream.thought.content;
  // The house is quiet at night: it carries through a wall or a door to whoever is up and near.
  const heard = sim.characters.filter((o) => o !== c && !o.away && !o.pose.asleep && o.level === c.level && Math.hypot(o.x - c.x, o.y - c.y) <= NIGHT_EARSHOT);
  const said = speak(sim, c, [{ act: 'Inform', kind: 'mumble', content }], { asleep: true });
  if (!said) return;
  if (heard.length === 0) {
    sim.record('mumbled', c, `${c.name} talked in ${c.sex === 'f' ? 'her' : 'his'} sleep. Nobody heard.`, {});
    return;
  }
  if (deed) for (const other of heard) learnCulprit(sim, other, deed, c.id, { kind: 'told', by: c.id }, 70);
  sim.record('sleep-talk', c, `${c.name} said it in ${c.sex === 'f' ? 'her' : 'his'} sleep: "${said.text}" ${heard.map((o) => o.name).join(' and ')} heard.`, { person: heard[0]!.id });
}

function dreamNow(sim: Sim, c: Character): void {
  const dream = makeDream(sim, c, c.whisper);
  c.whisper = null;
  c.dream = dream;
  c.dreamt = night(sim);
  if (dream.kind === 'nightmare') {
    c.needs.energy = clampNeed(c.needs.energy - 8);
    addStress(sim, c, 3);
  }
  sim.record('dream', c, `${c.name} is dreaming${dream.text ? `: ${dream.text}` : '.'}`, {});
  sleepTalk(sim, c, dream);
}

/** The Voice whispers to a sleeper: it goes into the dream (section 7.1). */
export function whisper(sim: Sim, c: Character, statement: Statement): void {
  c.whisper = statement;
  sim.record('whispered', c, `The Voice whispered to ${c.name} in ${c.sex === 'f' ? 'her' : 'his'} sleep.`, {});
  // Already dreaming tonight: the dream takes a turn.
  if (c.dream && c.dreamt === night(sim)) dreamNow(sim, c);
}

/** On waking: most of it is gone. What stays is a fragment, and sometimes it is taken for real. */
function wake(sim: Sim, c: Character, dream: Dream): void {
  if (dream.kind === 'nightmare') addMoodlet(sim, c, { id: 'dream', label: 'had a bad dream', value: -6, hours: 4 });
  else if (dream.kind === 'good') addMoodlet(sim, c, { id: 'dream', label: 'had a lovely dream', value: 5, hours: 4 });
  const kept = sim.rng.next() < (dream.vivid ? 0.75 : 0.3) + (c.stage === 'child' ? 0.1 : 0);
  if (!kept) {
    c.dream = null;
    return;
  }
  dream.tellUntil = sim.tick + 3 * TICKS_PER_GAME_HOUR;
  remember(c.recall, { tick: sim.tick, what: 'dream', actor: null, target: null, where: null, weight: dream.kind === 'nightmare' ? -8 : 6, source: 'own', text: `Dreamt: ${dream.text}`, light: true }, c.id);
  // What the Voice whispered is half believed: weakly, and nobody is to blame if it proves false.
  const told = dream.whisper;
  if (told) {
    if (told.what === 'deed') {
      const deed = deedOf(sim, told.deed);
      if (deed) learnCulprit(sim, c, deed, told.culprit, { kind: 'dream' }, DREAMT);
    } else {
      const subject = subjectOfObject(told.object);
      const fact =
        told.relation === 'works'
          ? { subject, relation: 'works', value: told.value ? 'yes' : 'no' }
          : told.relation === 'holds'
            ? { subject, relation: 'holds', value: told.value ? 'food' : 'none' }
            : { subject, relation: `has:${told.item}`, value: told.value ? 'yes' : 'no' };
      takeIn(sim, c, fact, { kind: 'dream' }, DREAMT);
    }
  }
  // A small child's nightmare about the place they fear: now there is something in there.
  const fear = c.fears.find((f) => f.room);
  if (dream.kind === 'nightmare' && c.stage === 'child' && fear?.room) {
    learn(c.beliefs, { subject: `room:${fear.room}`, relation: 'haunted', object: 'yes', confidence: DREAMT, source: { kind: 'dream' }, tick: sim.tick }, sim.tick);
  }
}

/** At breakfast, or to whoever is about: the dream, as far as it is remembered. */
function tell(sim: Sim, c: Character, dream: Dream): void {
  if (sim.tick > dream.tellUntil) {
    c.dream = null;
    return;
  }
  if (c.meltdown || c.outing || c.task?.person != null || c.saying) return;
  const about = witnesses(sim, c).filter((o) => !o.meltdown);
  if (about.length === 0) return;
  const said = speak(sim, c, [dream.thought], { to: about[0]! });
  if (!said) return;
  c.dream = null;
  for (const other of about) {
    if (other.personality.playfulness < 55) continue;
    react(sim, other, '😄');
    const relation = other.relations[c.id];
    if (relation) relation.affinity = Math.min(100, relation.affinity + 1);
  }
  sim.record('dream-told', c, `${c.name} told ${about[0]!.name} the dream: "${said.text}"`, { person: about[0]!.id });
}

/** Once a game minute. */
export function updateDreams(sim: Sim): void {
  if (!sim.life) return;
  const hour = sim.date.hour;
  for (const c of sim.characters) {
    if (c.away) continue;
    const dream = c.dream;
    if (c.pose.asleep) {
      // Once a night, somewhere in the small hours; at once, if the Voice has whispered.
      const due = c.dreamt !== night(sim) && (hour >= 23 || hour < 5) && sim.rng.next() < 1 / 90;
      if (due || (c.whisper && !dream)) dreamNow(sim, c);
      // The bubble fades after half an hour; the dream is theirs until they wake.
      continue;
    }
    if (!dream) continue;
    if (dream.tellUntil === 0) wake(sim, c, dream);
    else tell(sim, c, dream);
  }
}

/** Whether the dream is being dreamt right now, for the bubble over the bed. */
export function dreaming(sim: Sim, c: Character): Dream | null {
  return c.pose.asleep && c.dream && sim.tick - c.dream.tick < 30 * TICKS_PER_GAME_MINUTE ? c.dream : null;
}
