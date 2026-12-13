import { CLEAN, REPAIR, ROW, type ActionDef } from '../agent/actions.ts';
import { hasQuirk, type Character, type Desire, type Fear } from '../agent/character.ts';
import { addShame, addStress, react, witnesses } from '../agent/feelings.ts';
import { addMoodlet, endTask } from '../agent/life.ts';
import { NEEDS } from '../agent/needs.ts';
import { bond, startSocial } from '../agent/social.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, dateAtTick } from '../core/calendar.ts';
import { the } from '../core/text.ts';
import type { Sim } from '../sim.ts';
import type { WorldObject } from '../world/types.ts';
import { SEEN, believed, confidenceNow, findBelief, learn, subjectOfObject, ACT_ON, type Belief, type BeliefSource } from './beliefs.ts';
import { attitude, concerns, feeling, memoriesAbout, remember, settle, type Attitude, type Memory } from './memory.ts';
import { lookAround, noticeBroken, noticeMissing, sight, updateCases } from './secrets.ts';
import { greet } from '../talk/conversation.ts';
import { speak } from '../talk/speech.ts';
import { objectRef, person, thing, voiceRef, type Clause, type Ref, type Thought } from './thought.ts';

/**
 * The mind in motion (docs/design.md sections 4.6, 4.10 and 7): what a
 * character notices, what they make of it, whom they are glad or sorry to
 * see, what they want and what they dread.
 */

/** Two people who have not seen each other for this long meet again when they do. */
export const APART = 3 * TICKS_PER_GAME_HOUR;
/** What being caught out costs the Voice in Trust (section 9.4). */
export const VOICE_CAUGHT = 20;
/** A fear makes whatever leads into it this much less appealing. */
export const FEAR_FACTOR = 0.15;
/** A fear faced this often fades for good. */
export const FEAR_FADES_AFTER = 4;
/** Dirt at which a room counts as filthy to someone who dreads that. */
const FILTHY = 75;
const MAX_DESIRES = 3;
/** What a tip from the Voice that turns out true gives back (section 9.4). */
export const VOICE_RIGHT = 4;
/** What being told something false costs the teller in Trust, lie or honest mistake. It comes back with time. */
export const MISLED_TRUST = 5;
/** A kindness of this weight is thanked for at the next meeting: being looked after while ill, not every pat on the back. */
const THANKS = 45;
const WISH_DAYS = 3;
/** The chance per waking hour that a hobby sets them wanting something: about two wishes a week each. */
const WISH_CHANCE = 0.025;

// ---------------------------------------------------------------------------
// Beliefs
// ---------------------------------------------------------------------------

/** Whether the character holds this object to be broken. With no idea either way, things are taken to work. */
export function thinksBroken(c: Character, object: WorldObject, tick: number): boolean {
  return c.beliefs.length > 0 && believed(c.beliefs, subjectOfObject(object.index), 'works', tick) === 'no';
}

/** Whether the character holds this store of food to be empty. With no idea either way, there is food. */
export function thinksEmpty(c: Character, source: WorldObject, tick: number): boolean {
  return c.beliefs.length > 0 && believed(c.beliefs, subjectOfObject(source.index), 'holds', tick) === 'none';
}

/** Whether the character holds that there is some of this in a store: "cake" in the fridge. Nobody takes a treat for granted. */
export function thinksHas(c: Character, object: WorldObject, item: string, tick: number): boolean {
  return believed(c.beliefs, subjectOfObject(object.index), `has:${item}`, tick) === 'yes';
}

/** Says something out loud that is not part of a conversation: an outcry, a greeting in passing. */
function say(sim: Sim, c: Character, thoughts: Thought[], options: { to?: Character; here?: Ref } = {}): void {
  if (sim.lang && c.talk === null) speak(sim, c, thoughts, options);
}

/** The store an action takes its food from: the object itself, or the nearest of the right type on the same level, or any. */
export function foodSource(sim: Sim, object: WorldObject, action: ActionDef): WorldObject | null {
  const takes = action.takes;
  if (!takes) return null;
  if (object.type.id === takes.from) return object;
  let best: WorldObject | null = null;
  let bestD = Infinity;
  for (const other of sim.world.objects) {
    if (other.type.id !== takes.from) continue;
    const d = Math.abs(other.x - object.x) + Math.abs(other.y - object.y) + (other.level === object.level ? 0 : 100);
    if (d < bestD) {
      bestD = d;
      best = other;
    }
  }
  return best;
}

export function sourceText(sim: Sim, source: BeliefSource): string {
  if (source.kind === 'told') return ` ${sim.characters[source.by]?.name ?? 'Someone'} had said otherwise.`;
  if (source.kind === 'voice') return ' The Voice had said otherwise.';
  return '';
}

/** What the Voice said has turned out true: it is taken at its word a little more the next time (section 9.4). */
export function voiceRight(c: Character, old: Belief | undefined, value: string): void {
  if (old && old.source.kind === 'voice' && old.object === value) c.voiceTrust = Math.min(100, c.voiceTrust + VOICE_RIGHT);
}

/** Whether a belief that proved false was somebody's word: not their own eyes, a dream, or a guess of their own. */
function wasTold(wrong: Belief | null): wrong is Belief {
  return wrong !== null && (wrong.source.kind === 'told' || wrong.source.kind === 'voice');
}

/** The character sees the state of an object: whether it works. */
export function see(sim: Sim, c: Character, object: WorldObject): void {
  const subject = subjectOfObject(object.index);
  const old = findBelief(c.beliefs, subject, 'works');
  // Things are expected to work: only what is broken, or was held to be, is worth a thought.
  if (!object.broken && !old) return;
  const value = object.broken ? 'no' : 'yes';
  if (old && old.object === value && old.source.kind === 'seen') {
    old.tick = sim.tick;
    return;
  }
  voiceRight(c, old, value);
  const result = learn(c.beliefs, { subject, relation: 'works', object: value, confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
  // Broken, and not by itself: who did that?
  if (object.broken) noticeBroken(sim, c, object);
  const name = the(object.type.name);
  const lied = wasTold(result.disproved);
  if (lied) {
    const text = object.broken ? `${c.name} found ${name} broken.` : `${c.name} saw that ${name} works after all.`;
    misled(sim, c, result.disproved!, text, { subject: objectRef(object.type.id, object.index), verb: 'be', object: { kind: 'thing', id: 'broken' }, mode: object.broken ? 'is' : 'is-not' });
    sim.record('found-out', c, text + sourceText(sim, result.disproved!.source), { object: object.index });
  }
}

/** What they came for is broken. */
export function letDown(sim: Sim, c: Character, object: WorldObject): void {
  const name = the(object.type.name);
  addMoodlet(sim, c, { id: 'let-down', label: '', value: -3, hours: 1 }, `found ${name} broken`);
  sim.record('found', c, `${c.name} found ${name} broken.`, { object: object.index });
  say(sim, c, [{ act: 'Complain', tone: 'irritated', content: { subject: objectRef(object.type.id, object.index), verb: 'be', object: thing('broken') } }]);
}

/**
 * The character sees what else is kept in a store: the cake someone baked, or
 * that there is none after all, whatever they were told (section 8.8).
 */
export function lookForItems(sim: Sim, c: Character, source: WorldObject): void {
  const subject = subjectOfObject(source.index);
  const here = objectRef(source.type.id, source.index);
  for (const [item, count] of Object.entries(source.items)) {
    if (count <= 0) continue;
    voiceRight(c, findBelief(c.beliefs, subject, `has:${item}`), 'yes');
    learn(c.beliefs, { subject, relation: `has:${item}`, object: 'yes', confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
  }
  for (const belief of [...c.beliefs]) {
    if (belief.subject !== subject || !belief.relation.startsWith('has:') || belief.object !== 'yes') continue;
    const item = belief.relation.slice(4);
    if ((source.items[item] ?? 0) > 0) continue;
    const wrong = learn(c.beliefs, { subject, relation: belief.relation, object: 'no', confidence: 100, source: SEEN, tick: sim.tick }, sim.tick).disproved;
    const lied = wasTold(wrong);
    const name = the(source.type.name);
    const text = `${c.name} found no ${item} in ${name}.`;
    const missing: Clause = { subject: here, verb: 'hold', object: thing(item), mode: 'is-not' };
    addMoodlet(sim, c, { id: 'let-down', label: '', value: -4, hours: 1 }, `found no ${item} in ${name}`);
    react(sim, c, '😩');
    const thoughts: Thought[] = [{ act: 'Complain', tone: 'sad', content: missing }];
    if (lied) {
      misled(sim, c, wrong, text, missing);
      // Whoever said so said what was not: of the Voice, that is put plainly.
      if (wrong.source.kind === 'voice') thoughts.push({ act: 'Accuse', tone: 'angry', content: { subject: voiceRef(), verb: 'lie', time: 'past' } });
    }
    sim.record('found-out', c, text + (lied ? sourceText(sim, wrong.source) : ''), { object: source.index });
    say(sim, c, thoughts, { here });
    // Somebody had it.
    noticeMissing(sim, c, source, item);
  }
}

/** The character opens a store of food and sees whether there is any. */
export function lookInside(sim: Sim, c: Character, source: WorldObject): void {
  const subject = subjectOfObject(source.index);
  const value = source.stock > 0 ? 'food' : 'none';
  const old = findBelief(c.beliefs, subject, 'holds');
  voiceRight(c, old, value);
  const result = learn(c.beliefs, { subject, relation: 'holds', object: value, confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
  if (!result.news && old) return;
  const name = the(source.type.name);
  const lied = wasTold(result.disproved);
  if (value === 'none') {
    const text = `${c.name} found ${name} empty.`;
    // Whoever is standing by sees it too.
    for (const other of witnesses(sim, c)) learn(other.beliefs, { subject, relation: 'holds', object: value, confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
    addMoodlet(sim, c, { id: 'let-down', label: '', value: -4, hours: 1 }, `found ${name} empty`);
    react(sim, c, '😩');
    if (lied) misled(sim, c, result.disproved!, text, { subject: objectRef(source.type.id, source.index), verb: 'hold', object: { kind: 'thing', id: 'food' }, mode: 'is-not' });
    sim.record('found-out', c, text + (lied ? sourceText(sim, result.disproved!.source) : ''), { object: source.index });
  } else if (lied) {
    const text = `${c.name} found food in ${name} after all.`;
    misled(sim, c, result.disproved!, text, { subject: objectRef(source.type.id, source.index), verb: 'hold', object: { kind: 'thing', id: 'food' } });
    sim.record('found-out', c, text + sourceText(sim, result.disproved!.source), { object: source.index });
  }
}

/** A belief turned out false: they remember who told them (section 7). */
export function misled(sim: Sim, c: Character, wrong: Belief, text: string, clause: Clause): void {
  const by = wrong.source.kind === 'told' ? wrong.source.by : null;
  if (by !== null) {
    const relation = c.relations[by];
    if (relation) relation.trust = Math.max(0, relation.trust - MISLED_TRUST);
  }
  // The Voice caught out is taken at its word less the next time (section 9.4).
  if (wrong.source.kind === 'voice') c.voiceTrust = Math.max(0, c.voiceTrust - VOICE_CAUGHT);
  const memory: Memory = { tick: sim.tick, what: 'misled', actor: by, target: c.id, where: roomIdOf(sim, c), weight: -25, source: 'own', clause, text };
  if (wrong.source.kind === 'voice') memory.by = 'voice';
  remember(c.recall, memory, c.id);
}

/**
 * Someone tells the character a fact. They take it in if they trust the
 * teller more than what they held before, or if the teller's news is `fresher`
 * than theirs. Returns whether they now believe it.
 */
export function hear(sim: Sim, c: Character, subject: string, relation: string, value: string, source: BeliefSource, confidence: number, fresher = false): boolean {
  const result = learn(c.beliefs, { subject, relation, object: value, confidence, source, tick: sim.tick }, sim.tick, fresher);
  return result.belief.object === value;
}

/** Two people who talk pass on what they know of the house: what is broken, what is mended, whether there is food. */
export function shareNews(sim: Sim, a: Character, b: Character): void {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    const trust = to.relations[from.id]?.trust ?? 50;
    for (const belief of [...from.beliefs]) {
      // Only what they saw themselves is passed on. Hearsay that travels on and drifts comes with gossip (step 6).
      if (belief.source.kind !== 'seen' || confidenceNow(belief, sim.tick) < ACT_ON) continue;
      const known = findBelief(to.beliefs, belief.subject, belief.relation);
      if (known && (known.object === belief.object || known.tick >= belief.tick)) continue;
      // Old news is not news: "it works" is only worth saying to someone who thinks it does not.
      if (!known && (belief.object === 'yes' || belief.object === 'food')) continue;
      // The teller saw it after the listener last did: that settles it between people who trust each other at all.
      hear(sim, to, belief.subject, belief.relation, belief.object, { kind: 'told', by: from.id }, trust, !!known);
    }
  }
}

/** The groceries have come: nobody goes on thinking the fridge is empty. */
export function forgetEmpty(c: Character, source: WorldObject): void {
  const subject = subjectOfObject(source.index);
  c.beliefs = c.beliefs.filter((b) => !(b.subject === subject && b.relation === 'holds'));
}

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------

function roomIdOf(sim: Sim, c: Character): string | null {
  return sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y))?.id ?? null;
}

/**
 * Something happened that the character will remember (section 4.10).
 * `actor` did it to `target`; `text` is the plain sentence, kept until speech
 * can tell it from the clause.
 */
export function experience(
  sim: Sim,
  c: Character,
  what: string,
  actor: number | null,
  target: number | null,
  weight: number,
  text: string,
  open = false,
): Memory | null {
  const subject = actor !== null ? person(actor) : person(c.id);
  const clause: Clause = { subject, verb: what, time: 'past' };
  if (target !== null && target !== actor) clause.object = person(target);
  const memory: Memory = { tick: sim.tick, what, actor, target, where: roomIdOf(sim, c), weight, source: 'own', clause, text };
  if (open) memory.open = true;
  return remember(c.recall, memory, c.id);
}

/**
 * `culprit` wronged `victim`. The wrong stays open until it is settled, and
 * it can set both of them wanting something: to get even, or to make it up.
 */
export function wronged(sim: Sim, victim: Character, culprit: Character, what: string, weight: number, text: string): void {
  experience(sim, victim, what, culprit.id, victim.id, weight, text, true);
  if (victim.personality.kindness < 55 || hasQuirk(victim, 'grudge-holder')) {
    addDesire(sim, victim, { kind: 'even', label: `get even with ${culprit.name}`, person: culprit.id, need: 1, done: 0, until: sim.tick + WISH_DAYS * TICKS_PER_DAY });
  }
  const role = culprit.relations[victim.id]?.role;
  if (culprit.personality.kindness >= 60 || role === 'spouse') {
    addDesire(sim, culprit, { kind: 'make-up', label: `make it up with ${victim.name}`, person: victim.id, need: 1, done: 0, until: sim.tick + WISH_DAYS * TICKS_PER_DAY });
  }
}

/** Whether one person still holds something against another. */
export function grievance(victim: Character, culprit: number): Memory | null {
  for (const m of victim.recall.memories) if (m.open && m.actor === culprit && m.target === victim.id) return m;
  return null;
}

/**
 * Settles what `victim` holds against `culprit`: by an apology, by making up,
 * by paying it back, or by time. Returns whether there was anything to settle.
 */
export function settleWith(sim: Sim, victim: Character, culprit: Character, how: NonNullable<Memory['settled']>): boolean {
  if (settle(victim.recall, culprit.id, how) === 0) return false;
  victim.moodlets = victim.moodlets.filter((m) => m.id !== `sore-${culprit.id}`);
  culprit.moodlets = culprit.moodlets.filter((m) => m.id !== `snub-${victim.id}`);
  const even = victim.desires.find((d) => d.kind === 'even' && d.person === culprit.id);
  if (even) {
    if (how === 'paid-back') fulfil(sim, victim, even, `${victim.name} got even with ${culprit.name}.`);
    else dropDesire(victim, even);
  }
  const makeUp = culprit.desires.find((d) => d.kind === 'make-up' && d.person === victim.id);
  if (makeUp) {
    if (how === 'apology' || how === 'made-up') fulfil(sim, culprit, makeUp, `${culprit.name} made it up with ${victim.name}.`);
    else dropDesire(culprit, makeUp);
  }
  return true;
}

/** How long a wrong stays open by itself: the kind forgive quickly, a grudge-holder almost never (section 4.10). */
export function forgivesAfter(c: Character): number {
  const days = c.personality.kindness >= 70 ? 1 : c.personality.kindness >= 45 ? 4 : 8;
  return days * TICKS_PER_DAY * (hasQuirk(c, 'grudge-holder') ? 4 : 1);
}

function forgive(sim: Sim, c: Character): void {
  const after = forgivesAfter(c);
  for (const m of c.recall.memories) {
    if (!m.open || m.actor === null || sim.tick - m.tick < after) continue;
    const culprit = sim.characters[m.actor];
    if (!culprit) continue;
    if (settleWith(sim, c, culprit, 'forgiven')) sim.record('forgave', c, `${c.name} has forgiven ${culprit.name}.`, { person: culprit.id });
  }
}

/** How one person feels about another right now, in a word and with its reason. */
export function attitudeTo(sim: Sim, c: Character, other: Character): Attitude {
  return attitude(c.recall, other.id, c.id, c.relations[other.id]?.affinity ?? 0, sim.tick);
}

// ---------------------------------------------------------------------------
// Meeting again
// ---------------------------------------------------------------------------

/**
 * The character sees someone they have not seen for a while, and the
 * strongest memories about them come back (section 4.10): the mood shifts at
 * once, and behaviour follows the attitude.
 */
export function meet(sim: Sim, c: Character, other: Character): void {
  const about = attitudeTo(sim, c, other);
  const a = c.name;
  const b = other.name;

  if (about.grievance) {
    // A wrong not yet settled: a cold greeting, however warm things were before.
    addMoodlet(sim, c, { id: `sore-${other.id}`, label: `is still sore at ${b}`, value: -5, hours: 2 });
    addMoodlet(sim, other, { id: `snub-${c.id}`, label: `got the cold shoulder from ${a}`, value: -3, hours: 3 });
    react(sim, c, '😒', 2);
    const content: Clause = { subject: person(c.id), verb: 'greet', object: person(other.id), time: 'past' };
    const thought = about.grievance.clause
      ? { act: 'Greet' as const, tone: 'cold' as const, content, reason: about.grievance.clause, link: 'because' as const }
      : { act: 'Greet' as const, tone: 'cold' as const, content };
    // The first cold shoulder is worth telling of; the ones after it are more of the same.
    sim.record(about.grievance.shown ? 'greeted' : 'snubbed', c, `${a} gave ${b} the cold shoulder.`, { person: other.id, thought });
    about.grievance.shown = true;
    greet(sim, c, other, true);
    // Those with a short fuse have it out there and then.
    const hot = about.word === 'hostile' || c.personality.calm < 40;
    const spent = c.moodlets.some((m) => m.id === `row-${other.id}` || m.id === 'meltdown');
    const free = c.task === null || (!c.task.commanded && c.task.person === null && !c.pose.asleep);
    // Nobody stops for a row on the way to the toilet.
    const pressed = NEEDS.some((need) => c.alarms[need]);
    if (hot && !spent && free && !pressed && !other.meltdown && sim.autonomy && sim.rng.next() < 0.4) {
      if (c.task) endTask(sim, c, false);
      startSocial(sim, c, other, ROW, false, 'has not forgotten');
    }
    return;
  }

  // A kindness not yet acknowledged.
  const kindness = memoriesAbout(c.recall, other.id, sim.tick).find((m) => m.actor === other.id && m.target === c.id && m.weight >= THANKS && !m.thanked);
  if (kindness) {
    // One thank-you covers everything they did.
    for (const m of c.recall.memories) if (m.actor === other.id && m.target === c.id && m.weight > 0) m.thanked = true;
    bond(c, other, 2);
    react(sim, c, '🙏', 2);
    react(sim, other, '😊', 2);
    sim.record('thanked', c, `${a} thanked ${b}.`, { person: other.id });
    const thanks: Thought = { act: 'Thank', tone: 'warm', content: { subject: person(c.id), verb: 'thank', object: person(other.id) } };
    if (kindness.clause) thanks.reason = kindness.clause;
    say(sim, c, [thanks], { to: other });
    return;
  }

  // Embarrassed in front of them not long ago: cannot look them in the eye.
  const shameful = c.recall.memories.find(
    (m) => (m.what === 'caught' || m.what === 'walked-in') && concerns(m, other.id) && sim.tick - m.tick < TICKS_PER_DAY && feeling(m, sim.tick) < -15,
  );
  if (shameful) {
    addShame(c, 6);
    react(sim, c, '😳', 2);
    sim.record('avoided', c, `${a} cannot look ${b} in the eye.`, { person: other.id });
    return;
  }

  if (about.word === 'devoted' || about.word === 'warm') {
    addMoodlet(sim, c, { id: 'glad', label: `was glad to see ${b}`, value: 3, hours: 1 });
    react(sim, c, '😊');
    sim.record('greeted', c, `${a} was glad to see ${b}.`, { person: other.id });
    greet(sim, c, other, false);
  } else if (about.word === 'cold' || about.word === 'hostile') {
    react(sim, c, '😒');
    sim.record('greeted', c, `${a} was not pleased to see ${b}.`, { person: other.id });
  }
}

// ---------------------------------------------------------------------------
// Fears
// ---------------------------------------------------------------------------

/** Dark enough to be afraid of: the evening and the night. */
function isDark(tick: number): boolean {
  const hour = dateAtTick(tick).hour;
  return hour >= 19 || hour < 7;
}

/** The fear that doing this, here and now, would mean facing, if any (section 4.6). */
export function fearOf(sim: Sim, c: Character, object: WorldObject, action: ActionDef): Fear | null {
  if (c.fears.length === 0) return null;
  const world = sim.world;
  const room = world.roomOf(object);
  for (const fear of c.fears) {
    // Not a place or a thing to do, but something that happens to them: faced when it happens.
    if (fear.event) continue;
    if (fear.action && fear.action !== action.id) continue;
    if (fear.room && room?.id !== fear.room) continue;
    if (fear.night && !isDark(sim.tick)) continue;
    if (fear.filthy) {
      // Cleaning it up is the cure, not the dread.
      if (action === CLEAN || action === REPAIR || action.cleans || !room || !world.objectsIn(room).some((o) => o.dirt >= FILTHY)) continue;
    }
    if (fear.watched) {
      const watched = sim.characters.some((o) => o !== c && !o.pose.asleep && world.roomAtTile(o.level, Math.floor(o.x), Math.floor(o.y)) === room);
      if (!watched) continue;
    }
    return fear;
  }
  return null;
}

/** The character does the thing they dread. It costs them; done often enough, the fear fades for good. */
export function faceFear(sim: Sim, c: Character, fear: Fear, paid: boolean): void {
  fear.faced++;
  react(sim, c, '😨', 3);
  say(sim, c, [{ act: 'Complain', tone: 'afraid', content: { subject: person(c.id), verb: 'feel', object: thing('fear'), amount: 80 } }]);
  if (fear.faced >= FEAR_FADES_AFTER) {
    c.fears = c.fears.filter((f) => f !== fear);
    addMoodlet(sim, c, { id: `brave-${fear.id}`, label: `got over the fear of ${fear.label}`, value: 8, hours: 72 });
    sim.record('overcame', c, `${c.name} is no longer afraid of ${fear.label}.`, {});
    return;
  }
  addMoodlet(sim, c, { id: `fear-${fear.id}`, label: `had to face ${fear.label}`, value: -12, hours: 3 });
  // Sent into it by the Voice, the order has already cost double.
  if (!paid) addStress(sim, c, 8);
  sim.record('feared', c, `${c.name} faced ${fear.label}, scared stiff.`, {});
}

// ---------------------------------------------------------------------------
// Desires
// ---------------------------------------------------------------------------

export function addDesire(sim: Sim, c: Character, desire: Desire): boolean {
  if (c.desires.length >= MAX_DESIRES) return false;
  if (c.desires.some((d) => d.kind === desire.kind && d.person === desire.person && d.hobby === desire.hobby)) return false;
  c.desires.push(desire);
  sim.record('wished', c, `${c.name} wants to ${desire.label}.`, desire.person === undefined ? {} : { person: desire.person });
  return true;
}

function dropDesire(c: Character, desire: Desire): void {
  c.desires = c.desires.filter((d) => d !== desire);
}

function fulfil(sim: Sim, c: Character, desire: Desire, text: string): void {
  dropDesire(c, desire);
  addMoodlet(sim, c, { id: `wish-${desire.kind}-${desire.hobby ?? desire.person}`, label: `did it: ${desire.label}`, value: 12, hours: 24 });
  react(sim, c, '🌟', 3);
  sim.record('wish', c, text, desire.person === undefined ? {} : { person: desire.person });
}

/** The wish that an action at an object would bring closer, if any. */
export function wishFor(c: Character, action: ActionDef): Desire | null {
  if (!action.hobby || c.desires.length === 0) return null;
  return c.desires.find((d) => d.kind === 'hobby' && d.hobby === action.hobby) ?? null;
}

/** Time spent on a hobby counts toward the wish that belongs to it. */
export function progressWish(sim: Sim, c: Character, action: ActionDef, hours: number): void {
  const wish = wishFor(c, action);
  if (!wish) return;
  wish.done += hours;
  if (wish.done >= wish.need) fulfil(sim, c, wish, `${c.name}'s wish came true: to ${wish.label}.`);
}

/** Once an hour: old wishes lapse, and now and then a new one forms out of what they love doing. */
function updateDesires(sim: Sim, c: Character): void {
  for (const desire of [...c.desires]) {
    if (desire.until === null || sim.tick < desire.until) continue;
    dropDesire(c, desire);
    if (desire.kind === 'hobby') addMoodlet(sim, c, { id: 'wish-lost', label: `never got round to it: ${desire.label}`, value: -4, hours: 12 });
    sim.record('wish-lost', c, `${c.name} gave up on the wish to ${desire.label}.`, {});
  }
  // One passing wish at a time; a lifelong one does not stand in the way of it.
  if (c.wishes.length === 0 || c.desires.some((d) => d.kind === 'hobby' && d.until !== null) || c.pose.asleep) return;
  if (sim.rng.next() >= WISH_CHANCE) return;
  const wish = sim.rng.pick(c.wishes);
  addDesire(sim, c, { kind: 'hobby', label: wish.label, hobby: wish.hobby, need: wish.hours, done: 0, until: wish.lasting ? null : sim.tick + WISH_DAYS * TICKS_PER_DAY });
}

// ---------------------------------------------------------------------------
// Once a game minute
// ---------------------------------------------------------------------------

/** What the character notices around them, and what it stirs up. */
export function updateMind(sim: Sim, c: Character): void {
  const hourly = sim.tick > 0 && sim.tick % TICKS_PER_GAME_HOUR === 0;
  if (hourly) {
    forgive(sim, c);
    updateDesires(sim, c);
    updateCases(sim, c);
  }
  // Where they are: what happens in a room after they leave it, they do not see.
  const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  const here = room ? room.id : null;
  if (here !== c.inRoom) {
    if (c.inRoom !== null) c.leftRoom[c.inRoom] = sim.tick;
    c.inRoom = here;
  }
  if (c.pose.asleep) return;

  // The things in the room they are in.
  if (room) {
    for (const object of sim.world.objectsIn(room)) see(sim, c, object);
    if (sim.deeds.length > 0) lookAround(sim, c, room.id);
  }

  // The people in sight.
  for (const other of witnesses(sim, c)) {
    const last = c.lastSeen[other.id] ?? 0;
    c.lastSeen[other.id] = sim.tick;
    sight(sim, c, other);
    // Someone using a thing shows that it works.
    const busy = other.task;
    if (busy && busy.object !== null && busy.phase === 'doing') see(sim, c, sim.world.objects[busy.object]!);
    if (sim.tick - last >= APART && !c.meltdown && !other.meltdown && c.activity !== 'on-stairs') meet(sim, c, other);
  }
}
