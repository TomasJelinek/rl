import { hasQuirk, type Character, type HumourStyle } from '../agent/character.ts';
import { addShame, addStress, react, relieve } from '../agent/feelings.ts';
import { addMoodlet } from '../agent/life.ts';
import { NEEDS, clampNeed } from '../agent/needs.ts';
import { bond } from '../agent/social.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { activityId } from '../mind/concepts.ts';
import type { Memory } from '../mind/memory.ts';
import { experience, settleWith, wronged } from '../mind/mind.ts';
import { objectRef, person, thing, type Clause, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { affinity, short, trustIn } from './moves.ts';
import { hearers, readingTicks, speak } from './speech.ts';
import type { Cue, Nickname, Talk } from './types.ts';
import { voiceOf } from './voice.ts';

/**
 * Humour, teasing and offence (docs/design.md section 8.6). No joke is
 * written in advance: each is built from something true about its target, a
 * mishap remembered, a failing, the thing they always say. How it lands
 * depends on who makes it, who is listening and how the target feels today.
 */
export type JokeKind = 'callback' | 'outing' | 'nick' | 'exaggerate' | 'compare' | 'worse' | 'mimic' | 'self' | 'dad';

/** What a joke is made of, apart from its words. */
export interface JokeRef {
  kind: JokeKind;
  /** Its material: the same joke told again has the same key, and goes stale. */
  key: string;
  /** What it touches on: a kind of mishap ("flooded"), a failing ("lazy"), "catchphrase". Some topics are sore. */
  topic: string;
  /** It goes for where it hurts. */
  harsh: boolean;
  /** It fits what the target is doing this minute. */
  apt: boolean;
  /** The nickname in it, if any. */
  nick?: string;
}

export interface Joke extends JokeRef {
  thoughts: Thought[];
}

export type Reaction = 'laughs' | 'banter' | 'hurt' | 'cries' | 'explodes' | 'groans';

export interface Landing {
  reaction: Reaction;
  /** What the target says to it. */
  thoughts: Thought[];
  gesture?: string;
  /** A joke of their own in answer, if that is how they took it. */
  comeback?: Joke;
  laughers: number;
}

/** What each style of humour reaches for first, and likes best in others. */
const STYLE_KINDS: Record<HumourStyle, readonly JokeKind[]> = {
  silly: ['exaggerate', 'compare', 'nick', 'mimic'],
  teasing: ['callback', 'outing', 'nick'],
  sarcastic: ['callback', 'worse', 'mimic'],
  dry: ['compare', 'worse'],
  pranks: ['nick', 'outing'],
  'self-mocking': ['self'],
  mean: ['callback', 'outing', 'worse', 'mimic'],
  dad: ['dad', 'compare'],
};

/** Mishaps that make a story at someone's expense. */
const EMBARRASSING: ReadonlySet<string> = new Set(['flooded', 'broke', 'burnt', 'dropped', 'accident', 'collapsed', 'ate']);
/** The ones that are below the belt. */
const HARSH: ReadonlySet<string> = new Set(['accident']);

/** A failing pushed too far, or held up against something in the house that shares it. */
const TRAIT_JOKES: Readonly<Record<string, { kind: 'exaggerate' | 'compare' | 'worse'; verb?: string; things: readonly string[] }>> = {
  lazy: { kind: 'exaggerate', verb: 'laze', things: ['sofa', 'armchair', 'bed'] },
  messy: { kind: 'worse', things: ['bin'] },
  slow: { kind: 'worse', things: ['washing_machine', 'boiler', 'dishwasher'] },
  silly: { kind: 'worse', things: ['toys', 'trampoline'] },
  greedy: { kind: 'compare', verb: 'eat', things: ['bin', 'fridge'] },
  loud: { kind: 'exaggerate', verb: 'snore', things: ['washing_machine', 'boiler'] },
};

/** Nobody makes the same joke twice in this long, and nobody jokes in passing more often than that. */
const SAME_JOKE = 6 * TICKS_PER_GAME_HOUR;
const QUIP_EVERY = 2 * TICKS_PER_GAME_HOUR;
const QUIP_CHANCE = 0.04;
/** How long a bystander lets a joke and the answer to it be heard before putting a word in. */
const SIDE_AFTER = 8 * TICKS_PER_GAME_MINUTE;
/** How often a running joke comes round again. */
const RUNNING_EVERY = 2 * TICKS_PER_DAY;
/** A joke told this long ago is fresh again. */
const STALE_FOR = 7 * TICKS_PER_DAY;

// ---------------------------------------------------------------------------
// What a sense of humour is read from
// ---------------------------------------------------------------------------

/** How good their jokes are, and how much they enjoy other people's: Playfulness, Intelligence, Creativity. 0–100. */
export function wit(c: Character): number {
  return Math.max(0, Math.min(100, c.personality.playfulness * 0.4 + c.attributes.intelligence * 3 + c.attributes.creativity * 3));
}

/** How well they take being the target: Calm, mood, and how they feel about the joker. Around 50 is an even temper. */
export function thickSkin(c: Character, joker: Character): number {
  return 15 + c.personality.calm * 0.5 + c.mood * 0.25 + affinity(c, joker) * 0.3 - c.stress * 0.2 - c.shame * 0.2;
}

/** Real things about someone that could be held against them, or laughed at. */
export function failings(c: Character): string[] {
  const list: string[] = [];
  if (c.personality.neatness < 30) list.push('messy');
  if (c.personality.activity < 35) list.push('lazy');
  if (c.personality.kindness < 45) list.push('mean');
  if (c.personality.playfulness > 80) list.push('silly');
  if (c.attributes.agility < 5) list.push('slow');
  if (hasQuirk(c, 'glutton')) list.push('greedy');
  if (hasQuirk(c, 'snorer')) list.push('loud');
  return list;
}

/** Whether a topic always hurts this person: a sore spot they came with, or a failure still fresh. */
export function isSore(sim: Sim, c: Character, topic: string): boolean {
  if (c.humour.sore.includes(topic)) return true;
  return c.recall.memories.some((m) => m.what === topic && m.actor === c.id && m.source === 'own' && m.weight <= -22 && sim.tick - m.tick < 3 * TICKS_PER_DAY);
}

/** The nickname the family has for someone, if one has stuck, or one already tried for the same thing. */
export function nicknameOf(sim: Sim, c: Character, from?: string): Nickname | null {
  return sim.nicknames.find((n) => n.of === c.id && (from === undefined ? n.stuck : n.from === from)) ?? null;
}

/**
 * A name earned from a deed: a title, and the deed in a word. "Captain Flood".
 * Only thought of here: it is a nickname once somebody has said it aloud.
 */
function coin(sim: Sim, joker: Character, target: Character, from: string): string | null {
  const lexicon = sim.lang?.lexicon;
  if (!lexicon || !lexicon.has('noun', `nick.${from}`)) return null;
  const voice = voiceOf(sim, joker, target);
  const title = lexicon.pick('noun', target.sex === 'f' ? 'title.f' : 'title.m', voice, sim.rng);
  const noun = lexicon.pick('noun', `nick.${from}`, voice, sim.rng);
  return title && noun ? `${title.text} ${noun.text}` : null;
}

/** How long after one joke the next may come: the playful hardly wait, the rest make one now and then. */
export function jokeDue(sim: Sim, c: Character): boolean {
  const last = c.told.quip;
  return last === undefined || sim.tick - last >= (c.personality.playfulness >= 55 ? QUIP_EVERY : 4 * QUIP_EVERY);
}

/** Whether they are given to making jokes at all: the playful, those whose style needs no high spirits, and anyone with wit enough. */
export function inclined(c: Character): boolean {
  if (c.personality.playfulness >= 55) return true;
  if (c.humour.style === 'mean' || c.humour.style === 'sarcastic' || c.humour.style === 'self-mocking') return true;
  return c.personality.playfulness >= 35 && wit(c) >= 50;
}

// ---------------------------------------------------------------------------
// Where jokes come from
// ---------------------------------------------------------------------------

function tease(kind: JokeKind, content: Clause, extra: Partial<Thought> = {}): Thought {
  return { act: 'Tease', kind, tone: 'playful', content, ...extra };
}

/** How stale a joke is in this joker's mouth: 0 fresh, 1 told once lately, and so on. */
function staleness(sim: Sim, joker: Character, key: string): number {
  const use = joker.jokes[key];
  if (!use || sim.tick - use.last > STALE_FOR) return 0;
  return use.times;
}

/** A joke that landed well comes back as a family gag (section 8.6, running jokes). */
export function isRunning(joker: Character, key: string): boolean {
  return joker.jokes[key]?.running === true;
}

/** Counts a telling, and the laughs it got. Told again after it went down well, with four laughs in all: from now on it is a running joke. */
function told(sim: Sim, joker: Character, key: string, laughs: number): boolean {
  const use = (joker.jokes[key] ??= { times: 0, laughs: 0, last: sim.tick });
  if (sim.tick - use.last > STALE_FOR) use.times = 0;
  use.times++;
  use.last = sim.tick;
  use.laughs += laughs;
  joker.told.quip = sim.tick;
  if (use.running || use.times < 2 || use.laughs < 4) return false;
  use.running = true;
  return true;
}

/** Whether what the target is doing this minute has to do with a memory: off to the bath they once flooded. */
function atItAgain(sim: Sim, target: Character, memory: Memory): Clause | null {
  const task = target.task;
  if (!task || task.object === null) return null;
  const object = sim.world.objects[task.object]!;
  const action = sim.catalog.find(object.type.id, task.action);
  if (!action || action.hidden || sim.catalog.own(object.type.id).indexOf(action) < 0) return null;
  const deed = memory.deed === undefined ? null : sim.deeds.find((d) => d.id === memory.deed);
  const same = deed ? deed.object === object.index : memory.where !== null && sim.world.roomOf(object)?.id === memory.where && (memory.what === 'burnt' || memory.what === 'dropped') === (action.group === 'meal' || action.takes !== undefined);
  if (!same) return null;
  return { subject: person(target.id), verb: 'do', object: thing(activityId(object.type.id, action.id)) };
}

/** Everything the joker could make a joke about the target out of, right now. */
function materials(sim: Sim, joker: Character, target: Character): Joke[] {
  const jokes: Joke[] = [];
  const you = person(target.id);

  // Callbacks: an embarrassing memory, their own or one they were told of.
  const seen = new Set<string>();
  for (const memory of joker.recall.memories) {
    if (!EMBARRASSING.has(memory.what) || memory.actor !== target.id || !memory.clause || sim.tick - memory.tick > 21 * TICKS_PER_DAY) continue;
    const key = `cb:${memory.what}@${memory.tick}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const harsh = HARSH.has(memory.what);
    const clause: Clause = { ...memory.clause, subject: you };
    const base = { key, topic: memory.what, harsh };
    const again = atItAgain(sim, target, memory);
    // A nickname needs someone witty to coin it; once coined, anyone can use it.
    const known = nicknameOf(sim, target, memory.what);
    const name = known?.name ?? (wit(joker) >= 60 && !harsh ? coin(sim, joker, target, memory.what) : null);
    if (again && name) jokes.push({ ...base, kind: 'outing', apt: true, nick: name, thoughts: [tease('outing', clause, { reason: again, name })] });
    else if (name && (known?.stuck || sim.rng.next() < 0.4)) jokes.push({ ...base, kind: 'nick', apt: false, nick: name, thoughts: [tease('nick', clause, { name })] });
    else jokes.push({ ...base, kind: 'callback', apt: again !== null, thoughts: [tease('callback', clause)] });
  }

  // A name that has stuck is everyone's to use, whether or not they know where it came from.
  const stuck = nicknameOf(sim, target);
  if (stuck && !jokes.some((j) => j.nick === stuck.name)) {
    jokes.push({ kind: 'nick', key: `nick:${target.id}`, topic: stuck.from, harsh: false, apt: false, nick: stuck.name, thoughts: [tease('nick', { subject: you, verb: 'be' }, { name: stuck.name })] });
  }

  // A real trait pushed too far, or the target held up against something that shares it.
  const day = Math.floor(sim.tick / TICKS_PER_DAY);
  for (const trait of failings(target)) {
    const joke = TRAIT_JOKES[trait];
    if (!joke) continue;
    const things = joke.things.filter((type) => sim.world.objects.some((o) => o.type.id === type));
    const type = things[(day + joker.id) % Math.max(1, things.length)];
    if (!type) continue;
    const base = { key: `trait:${trait}:${type}:${target.id}`, topic: trait, harsh: false, apt: false };
    if (joke.kind === 'worse') {
      jokes.push({ ...base, kind: 'worse', thoughts: [tease('worse', { subject: you, verb: 'be', object: thing(trait), amount: 70 }, { reason: { subject: objectRef(type), verb: 'be', object: thing(trait) } })] });
    } else {
      jokes.push({ ...base, kind: joke.kind, thoughts: [tease(joke.kind, { subject: you, verb: joke.verb!, object: objectRef(type) })] });
    }
  }

  // The thing they always say, said back at them.
  if (target.speech.catchphrase) jokes.push({ kind: 'mimic', key: `mimic:${target.id}`, topic: 'catchphrase', harsh: false, apt: false, thoughts: [tease('mimic', { subject: you, verb: 'say' })] });
  return jokes;
}

/**
 * The best joke this joker has on this target just now, or null if there is
 * nothing to work with. Sent by the Voice (`ordered`), they make it whether
 * or not it is kind, fresh or wise.
 */
export function jokeAbout(sim: Sim, joker: Character, target: Character, ordered = false): Joke | null {
  const style = STYLE_KINDS[joker.humour.style];
  const kind = joker.personality.kindness >= 55;
  const mean = joker.personality.kindness < 45 || joker.humour.style === 'mean';
  const known = joker.soreSpots[target.id] ?? [];
  let best: Joke | null = null;
  let bestScore = -Infinity;
  for (const joke of materials(sim, joker, target)) {
    const use = joker.jokes[joke.key];
    if (!ordered && (target.butt[joke.key]?.snapped || (use && sim.tick - use.last < SAME_JOKE))) continue;
    // Told twice and nobody laughed: it is dropped, and so is one that has had its three goes. A family gag comes back, but not every day.
    const stale = staleness(sim, joker, joke.key);
    const running = isRunning(joker, joke.key);
    if (!ordered && (running ? sim.tick - use!.last < RUNNING_EVERY : stale >= 3 || (stale >= 2 && use!.laughs < 2))) continue;
    // Kind people steer away from where it hurts; mean ones aim for it, once they have learnt where that is.
    const sore = known.includes(joke.topic);
    if (!ordered && kind && (joke.harsh || sore)) continue;
    let score = joke.kind === 'outing' ? 40 : joke.kind === 'callback' ? 30 : joke.kind === 'nick' ? 26 : joke.kind === 'mimic' ? 16 : 20;
    if (style.includes(joke.kind)) score += 8;
    if (mean && sore) score += 10;
    score += running ? 6 : -12 * stale;
    score += sim.rng.next() * 6;
    if (score > bestScore) {
      best = joke;
      bestScore = score;
    }
  }
  return best;
}

/** A joke at their own expense, out of a mishap of their own (section 8.6, self-mockery). It offends nobody. */
export function selfJoke(sim: Sim, joker: Character): Joke | null {
  for (let i = joker.recall.memories.length - 1; i >= 0; i--) {
    const memory = joker.recall.memories[i]!;
    if (memory.source !== 'own' || memory.actor !== joker.id || !EMBARRASSING.has(memory.what) || HARSH.has(memory.what) || !memory.clause) continue;
    if (sim.tick - memory.tick > 3 * TICKS_PER_DAY) break;
    const key = `self:${memory.what}@${memory.tick}`;
    if (joker.jokes[key]) continue;
    return { kind: 'self', key, topic: memory.what, harsh: false, apt: false, thoughts: [tease('self', { ...memory.clause })] };
  }
  return null;
}

/** "I am hungry." "Hi, Hungry. I am Dad." */
export function dadJoke(feels: Clause): Joke | null {
  const what = feels.object?.kind === 'thing' ? feels.object.id : null;
  if (feels.verb !== 'feel' || !what || what === 'bladder' || what === 'bowel' || what === 'sickness') return null;
  return { kind: 'dad', key: `dad:${what}:${feels.subject.kind === 'person' ? feels.subject.id : ''}`, topic: 'dad', harsh: false, apt: true, thoughts: [tease('dad', feels)] };
}

// ---------------------------------------------------------------------------
// How a joke lands
// ---------------------------------------------------------------------------

/** How funny a joke is: the joker's Wit, their own kind of joke, how apt it is, and how often it has been heard. */
function funniness(sim: Sim, joker: Character, joke: JokeRef): number {
  let funny = 22 + wit(joker) * 0.55 + sim.rng.next() * 12 - 6;
  if (STYLE_KINDS[joker.humour.style].includes(joke.kind)) funny += 8;
  if (joke.apt) funny += 10;
  funny -= (isRunning(joker, joke.key) ? 4 : 16) * Math.min(3, staleness(sim, joker, joke.key));
  return funny;
}

/** Everyone else in earshot laughs, groans or stays silent (section 8.6, the audience). Returns how many laughed. */
function audienceReacts(sim: Sim, joker: Character, target: Character | null, audience: readonly Character[], funny: number, hurtful: boolean, dad: boolean): number {
  let laughers = 0;
  for (const h of audience) {
    let like = funny * 0.6 + wit(h) * 0.25 + affinity(h, joker) * 0.15;
    if (h.humour.style === joker.humour.style) like += 6;
    if (target) like -= affinity(h, target) * (hurtful ? 0.25 : 0.05);
    if (hurtful && h.personality.kindness >= 70) like -= 20;
    if (dad) like -= 25;
    if (like >= 52) {
      laughers++;
      h.needs.fun = clampNeed(h.needs.fun + 4);
      relieve(h, 2);
      bond(h, joker, 1, 0);
      react(sim, h, '😂', 2);
      sim.record('laughed', h, `${h.name} laughed.`, { person: joker.id });
    } else if (like < 34 || dad) {
      react(sim, h, '🙄', 2);
      // A dad joke earns a groan and a little Affinity anyway.
      if (dad) bond(h, joker, 0.5, 0);
    }
  }
  return laughers;
}

/** A week: how long a prank is remembered as something to answer. */
const PRANK_WAR = 7 * TICKS_PER_DAY;

/** What a prank is done with: whatever the house has to hand (section 8.6, pranks). */
function prankWith(sim: Sim, target: Character): string {
  const has = (type: string): boolean => sim.world.objects.some((o) => o.type.id === type);
  const whose = `${target.name}'s`;
  const ways = [`jumped out at ${target.name} from behind a door`, `balanced a cup of water over the door for ${target.name}`, `put a rubber spider on ${whose} pillow`];
  if (has('tv')) ways.push(`hid the TV remote from ${target.name}`);
  if (has('coffee_machine') && target.stage === 'adult') ways.push(`put salt in ${whose} coffee`);
  else if (has('fridge')) ways.push(`swapped the sugar for salt in ${whose} breakfast`);
  if (has('shoe_rack')) ways.push(`tied ${whose} shoelaces together`);
  return sim.rng.pick(ways);
}

/**
 * A prank is a joke done with objects (section 8.6): whoever sees it laughs or
 * does not, and a prank answered with a prank starts a prank war. Returns what
 * was done, for the log.
 */
export function playPrank(sim: Sim, prankster: Character, target: Character, laughed: boolean): string {
  const how = prankWith(sim, target);
  const audience = hearers(sim, prankster).filter((h) => h !== target && !h.meltdown);
  const funny = 26 + wit(prankster) * 0.5 + (prankster.humour.style === 'pranks' ? 8 : 0) + sim.rng.next() * 12 - 6;
  const laughers = audienceReacts(sim, prankster, target, audience, funny, !laughed, false);
  if (laughers === 0 && !laughed) addShame(prankster, 2);
  // An answer to a prank of theirs: now it is a war.
  const answered = sim.tick - (prankster.told[`pranked-by:${target.id}`] ?? -PRANK_WAR) < PRANK_WAR;
  target.told[`pranked-by:${prankster.id}`] = sim.tick;
  const key = `prank-war:${Math.min(prankster.id, target.id)}:${Math.max(prankster.id, target.id)}`;
  if (answered && sim.tick - (prankster.told[key] ?? -PRANK_WAR) >= PRANK_WAR) {
    prankster.told[key] = sim.tick;
    target.told[key] = sim.tick;
    sim.record('prank-war', prankster, `${prankster.name} and ${target.name} are in a prank war.`, { person: target.id });
  }
  return how;
}

/**
 * The joke has been made: the audience reacts, and the target laughs along,
 * gives one back, is hurt, cries or explodes (section 8.6, the target). What
 * that does to everyone happens here; the target's words are returned.
 */
export function land(sim: Sim, joker: Character, target: Character, joke: JokeRef): Landing {
  const audience = hearers(sim, joker).filter((h) => h !== target && !h.meltdown);
  const funny = funniness(sim, joker, joke);
  const butt = (target.butt[joke.key] ??= { laughed: 0, hurt: 0 });
  const sore = isSore(sim, target, joke.topic);
  const dad = joke.kind === 'dad';

  // An audience makes it worse; a joke they have made their own no longer stings.
  let skin = thickSkin(target, joker) + (funny - 50) * 0.2 - audience.length * 6;
  if (sore) skin -= 28;
  if (joke.harsh) skin -= 10;
  if (butt.laughed >= 2) skin += 30;

  let reaction: Reaction;
  let comeback: Joke | null = null;
  if (dad) reaction = wit(target) < 55 && target.stage === 'child' ? 'laughs' : 'groans';
  else if (skin < 30) {
    if (butt.hurt >= 2 || (target.personality.calm < 35 && target.stress >= 60)) reaction = 'explodes';
    else if (skin < 5 && (target.stage === 'child' || target.personality.kindness >= 70)) reaction = 'cries';
    else reaction = 'hurt';
  } else {
    reaction = 'laughs';
    if (wit(target) >= 60 && sim.rng.next() < 0.5) {
      comeback = jokeAbout(sim, target, joker);
      if (comeback && !comeback.harsh) reaction = 'banter';
      else comeback = null;
    }
  }
  const hurtful = reaction === 'hurt' || reaction === 'cries' || reaction === 'explodes';
  const laughers = audienceReacts(sim, joker, target, audience, funny, hurtful, dad);

  // --- The joker's side of it.
  if (told(sim, joker, joke.key, laughers + (reaction === 'laughs' || reaction === 'banter' ? 1 : 0))) {
    sim.record('running-joke', joker, `${joker.name} has a running joke about ${target.name}.`, { person: target.id });
  }
  if (joke.nick) {
    // Said aloud for the first time: now it is a name, and whoever said it coined it.
    let nickname = sim.nicknames.find((n) => n.of === target.id && n.name === joke.nick);
    if (!nickname && !nicknameOf(sim, target, joke.topic)) {
      nickname = { of: target.id, name: joke.nick, by: joker.id, tick: sim.tick, from: joke.topic, laughs: 0, stuck: false };
      sim.nicknames.push(nickname);
    }
    if (nickname) {
      nickname.laughs += laughers + (hurtful ? 0 : 1);
      // A nickname that gets laughs sticks, and the Chronicle records who coined it.
      if (!nickname.stuck && nickname.laughs >= 2) {
        nickname.stuck = true;
        const coiner = sim.characters[nickname.by]!;
        sim.record('nickname', target, `${target.name} has a nickname now: ${nickname.name}. ${coiner.name} coined it.`, { person: coiner.id });
      }
    }
  }
  // A joke that falls flat embarrasses the joker.
  if (laughers === 0 && (hurtful || reaction === 'groans') && !dad) addShame(joker, 3);
  sim.record('joke', joker, `${joker.name} made a joke about ${target.name}.`, { person: target.id });

  // --- The target's.
  const me = person(target.id);
  switch (reaction) {
    case 'groans':
      bond(target, joker, 1, 0);
      return { reaction, thoughts: [short(target, 'Disagree', 'groan')], gesture: '🙄', laughers };
    case 'laughs':
    case 'banter': {
      butt.laughed++;
      bond(target, joker, 2, 2);
      target.needs.fun = clampNeed(target.needs.fun + 3);
      joker.needs.fun = clampNeed(joker.needs.fun + 3);
      react(sim, target, '😄', 2);
      if (comeback) return { reaction, thoughts: comeback.thoughts, comeback, laughers };
      return { reaction, thoughts: [short(target, 'Agree', 'laugh', 'playful')], laughers };
    }
    default: {
      butt.hurt++;
      // The audience multiplies the Shame as it does the laughter.
      addShame(target, 4 + 4 * laughers);
      bond(target, joker, -3, 0);
      const text = `${joker.name} made fun of ${target.name}.`;
      // A harsh joke, or one aimed at a sore spot, is an open wrong; the rest just smarts.
      if (joke.harsh || sore) wronged(sim, target, joker, 'tease', -25, text);
      else experience(sim, target, 'tease', joker.id, target.id, -21, text);
      // Everyone who was there now knows where it hurts.
      for (const who of [joker, ...audience]) {
        const spots = (who.soreSpots[target.id] ??= []);
        if (!spots.includes(joke.topic)) spots.push(joke.topic);
      }
      const mishap = EMBARRASSING.has(joke.topic);
      if (reaction === 'explodes') {
        butt.snapped = true;
        react(sim, target, '💢', 3);
        addStress(sim, target, 18);
        sim.record('offended', target, `${text} ${target.name} has had enough of that joke.`, { person: joker.id });
        return { reaction, thoughts: [{ act: 'Complain', kind: 'enough', tone: 'angry', content: { subject: me, verb: 'feel', object: thing('stress'), amount: 100 } }], gesture: '💢', laughers };
      }
      addStress(sim, target, 5 + 2 * audience.length);
      react(sim, target, reaction === 'cries' ? '😢' : '😠', 3);
      sim.record('offended', target, `${text} ${target.name} ${reaction === 'cries' ? 'burst into tears' : 'did not find it funny'}.`, { person: joker.id });
      const thoughts: Thought[] = [short(target, 'Disagree', 'offence', reaction === 'cries' ? 'sad' : 'angry')];
      if (mishap) thoughts.push({ act: 'Deny', kind: 'fault', tone: 'angry', content: { subject: me, verb: 'say' } });
      sideWith(sim, joker, target, audience, SIDE_AFTER);
      return { reaction, thoughts, ...(reaction === 'cries' ? { gesture: '😢' } : {}), laughers };
    }
  }
}

/** A joke at the joker's own expense: whoever hears it laughs or does not, and nobody is the worse for it. */
export function landSelf(sim: Sim, joker: Character, joke: JokeRef): number {
  const audience = hearers(sim, joker).filter((h) => !h.meltdown);
  const laughers = audienceReacts(sim, joker, null, audience, funniness(sim, joker, joke) + 6, false, false);
  told(sim, joker, joke.key, laughers);
  // Laughing at it themselves takes the sting out of it.
  if (laughers > 0) joker.shame = Math.max(0, joker.shame - 6);
  sim.record('joke', joker, `${joker.name} made a joke at ${joker.sex === 'f' ? 'her' : 'his'} own expense.`, {});
  return laughers;
}

// ---------------------------------------------------------------------------
// Taking sides (section 8.5), and lines called across the room
// ---------------------------------------------------------------------------

/** Queues a line for a moment from now: an answer from someone who is not in the conversation. */
export function cue(sim: Sim, speaker: Character, to: Character | null, thoughts: Thought[], delay: number, gesture?: string, sorry = false): Cue {
  const line: Cue = { at: sim.tick + delay, speaker: speaker.id, to: to ? to.id : null, thoughts, ...(gesture ? { gesture } : {}), ...(sorry ? { sorry } : {}) };
  sim.cues.push(line);
  return line;
}

/** Says the lines whose moment has come. */
export function playCues(sim: Sim): void {
  for (const line of [...sim.cues]) {
    if (line.at > sim.tick) continue;
    const speaker = sim.characters[line.speaker]!;
    // Still in the middle of saying something else: in a moment.
    if (speaker.saying && speaker.saying.until > sim.tick && sim.tick - line.at < 3 * TICKS_PER_GAME_MINUTE) continue;
    sim.cues.splice(sim.cues.indexOf(line), 1);
    if (speaker.pose.asleep) continue;
    const to = line.to === null ? null : sim.characters[line.to]!;
    const said = speak(sim, speaker, line.thoughts, { to, ...(line.gesture ? { gesture: line.gesture } : {}) });
    if (!said) continue;
    // An apology counts once it has been said, and so does standing up for someone.
    if (line.sorry && to) {
      if (settleWith(sim, to, speaker, 'apology')) bond(speaker, to, 1, 3);
      sim.record('sorry', speaker, `${speaker.name} said sorry to ${to.name}.`, { person: to.id });
    }
    const target = line.sides === undefined ? undefined : sim.characters[line.sides];
    if (target && to) {
      relieve(target, 6);
      addMoodlet(sim, target, { id: 'stood-up-for', label: `${speaker.name} stood up for ${target.sex === 'f' ? 'her' : 'him'}`, value: 4, hours: 2 });
      bond(target, speaker, 2, 1);
      bond(speaker, to, -1, -2);
      sim.record('sided', speaker, `${speaker.name} took ${target.name}'s side against ${to.name}.`, { person: target.id, thought: { act: 'Comfort', content: { subject: person(speaker.id), verb: 'comfort', object: person(target.id), time: 'past' } } });
    }
    // And what was waiting on it follows.
    for (const next of line.then ?? []) sim.cues.push({ ...next, at: sim.tick + next.at });
  }
}

/**
 * Someone has been hurt by a joke in front of others: a kind bystander, or
 * one who likes the target better, comforts them and turns on the joker
 * (sections 8.5 and 8.6): "Enough, Ema. Say sorry to your brother."
 */
function sideWith(sim: Sim, joker: Character, target: Character, audience: readonly Character[], delay: number): void {
  const willing = audience.filter((h) => h.talk === null && (h.personality.kindness >= 60 || affinity(h, target) - affinity(h, joker) >= 15));
  willing.sort((a, b) => Number(b.stage === 'adult') - Number(a.stage === 'adult') || b.personality.kindness - a.personality.kindness || a.id - b.id);
  const sider = willing[0];
  if (!sider) return;
  const them = person(joker.id);
  const authority = sider.stage === 'adult' && joker.stage !== 'adult';
  const thoughts: Thought[] = authority
    ? [
        { act: 'Request', kind: 'enough', tone: 'irritated', content: { subject: them, verb: 'stop' } },
        { act: 'Request', kind: 'apologise', tone: 'irritated', content: { subject: them, verb: 'apologise-to', object: person(target.id) } },
      ]
    : [{ act: 'Request', kind: 'leave-alone', tone: 'irritated', content: { subject: them, verb: 'tease', object: person(target.id) } }];
  // What it does to the three of them happens when the line is said (see playCues).
  const line = cue(sim, sider, joker, thoughts, delay);
  line.sides = target.id;

  // What the joker makes of that, once they have heard it.
  const after = readingTicks('Enough. Say sorry to your brother.') + TICKS_PER_GAME_MINUTE;
  const gives = authority && sim.rng.next() < 0.3 + joker.personality.kindness / 200 + trustIn(joker, sider) / 400;
  if (gives) {
    line.then = [{ at: after, speaker: joker.id, to: target.id, thoughts: [{ act: 'Apologise', tone: 'ashamed', content: { subject: them, verb: 'apologise-to', object: person(target.id) } }], sorry: true }];
  } else {
    line.then = [{ at: after, speaker: joker.id, to: sider.id, thoughts: [short(joker, 'Disagree', 'dismiss', 'cold')], gesture: '🙄' }];
  }
}

/**
 * Witnesses to an argument join the side they have more Affinity with
 * (section 8.5). One bystander, once per row.
 */
export function takeSides(sim: Sim, talk: Talk): void {
  if (talk.joined) return;
  const a = sim.characters[talk.a]!;
  const b = sim.characters[talk.b]!;
  let best: { sider: Character; ally: Character; foe: Character; lean: number } | null = null;
  for (const h of hearers(sim, a)) {
    if (h === b || h.talk !== null || h.meltdown || NEEDS.some((n) => h.alarms[n])) continue;
    // Whoever is being picked on gets the benefit of the doubt.
    const lean = affinity(h, a) - affinity(h, b) - 8;
    if (Math.abs(lean) < 15 || (best && Math.abs(lean) <= Math.abs(best.lean))) continue;
    best = lean > 0 ? { sider: h, ally: a, foe: b, lean } : { sider: h, ally: b, foe: a, lean };
  }
  if (!best) return;
  talk.joined = true;
  const { sider, ally, foe } = best;
  const them = person(foe.id);
  const thoughts: Thought[] =
    sider.stage === 'adult' && foe.stage !== 'adult'
      ? [{ act: 'Request', kind: 'enough', tone: 'irritated', content: { subject: them, verb: 'stop' } }]
      : [{ act: 'Request', kind: 'leave-alone', tone: 'irritated', content: { subject: them, verb: 'tease', object: person(ally.id) } }];
  bond(sider, foe, -2, -3);
  bond(ally, sider, 2, 1);
  relieve(ally, 4);
  addStress(sim, foe, 4);
  sim.record('sided', sider, `${sider.name} took ${ally.name}'s side against ${foe.name}.`, { person: ally.id });
  cue(sim, sider, foe, thoughts, TICKS_PER_GAME_MINUTE);
}

// ---------------------------------------------------------------------------
// Jokes in passing
// ---------------------------------------------------------------------------

/**
 * Once a game minute: someone bored and playful, with company in sight, may
 * make a joke at one of them in passing (section 8.8, the third example).
 */
export function quip(sim: Sim, c: Character): void {
  if (!sim.lang || !sim.autonomy || c.pose.asleep || c.talk !== null || c.meltdown || c.sick || (c.saying && c.saying.until > sim.tick)) return;
  if (!jokeDue(sim, c) || c.task?.commanded) return;
  if (!inclined(c) || c.stress >= 70 || NEEDS.some((n) => c.alarms[n])) return;
  const company = hearers(sim, c).filter((o) => !o.meltdown && !o.sick && o.talk === null);
  if (company.length === 0) return;
  // The bored joke more.
  if (sim.rng.next() >= QUIP_CHANCE * (c.needs.fun < 50 ? 1.5 : 0.7) * (c.personality.playfulness >= 55 ? 1 : 0.5)) return;

  if (c.humour.style === 'self-mocking') {
    const own = selfJoke(sim, c);
    if (own && speak(sim, c, own.thoughts, { to: company[0]! })) landSelf(sim, c, own);
    return;
  }
  let best: { joke: Joke; target: Character } | null = null;
  for (const target of company) {
    // Laughing with, or laughing at: friends are teased, and so are rivals, by those who mean it.
    if (affinity(c, target) < 0 && c.personality.kindness >= 45) continue;
    const joke = jokeAbout(sim, c, target);
    if (joke && (!best || Number(joke.apt) > Number(best.joke.apt))) best = { joke, target };
  }
  if (!best) {
    c.told.quip = sim.tick - QUIP_EVERY / 2;
    return;
  }
  tellJoke(sim, c, best.target, best.joke);
}

/**
 * Makes a joke at someone, aloud: whoever hears it laughs or does not, and
 * the target answers once they have heard it out. Null if it could not be said.
 */
export function tellJoke(sim: Sim, joker: Character, target: Character, joke: Joke): Landing | null {
  const said = speak(sim, joker, joke.thoughts, { to: target });
  if (!said) return null;
  const landing = land(sim, joker, target, joke);
  cue(sim, target, joker, landing.thoughts, readingTicks(said.text), landing.gesture);
  // A joke back is a joke in its turn.
  if (landing.comeback) land(sim, target, joker, landing.comeback);
  return landing;
}
