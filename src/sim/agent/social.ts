import { TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { experience, settleWith, shareNews, wronged } from '../mind/mind.ts';
import { closeTalk, openTalk, stepTalk, talkOf } from '../talk/conversation.ts';
import { playPrank } from '../talk/humour.ts';
import type { Sim } from '../sim.ts';
import { ALL_DIRS, DIR_VECTORS, type TilePos } from '../world/types.ts';
import type { World } from '../world/world.ts';
import { SORRY, CHAT, COMFORT, HUG, PRANK, ROW, type ActionDef } from './actions.ts';
import { hasQuirk, tileOf, type Character, type Task } from './character.ts';
import { staleness } from './decide.ts';
import { NATURAL_AFFINITY, addShame, addStress, react, relieve, witnesses } from './feelings.ts';
import { addMoodlet, endTask, newTask } from './life.ts';
import { NEEDS, clampNeed } from './needs.ts';
import { QUIET, startWalk, stopWalking } from './walk.ts';

/** How close two people have to be to do something together, in tiles. */
const REACH = 1.6;
const MAX_TRIES = 3;
/** What the one on the receiving end shows. */
const REACTIONS: Record<string, string> = { chat: '💬', hug: '🤗', row: '💢', prank: '😳', comfort: '🥲' };
/** What is done in words, once there is a language to do it in (section 8.4). */
const SPOKEN: ReadonlySet<ActionDef> = new Set([CHAT, ROW, COMFORT, SORRY]);

/** The tiles next to a tile that can be stepped to from it. */
function spotsBeside(world: World, at: TilePos): TilePos[] {
  const spots: TilePos[] = [];
  for (const side of ALL_DIRS) {
    if (world.step(at.level, at.x, at.y, side) !== 'open') continue;
    const v = DIR_VECTORS[side];
    spots.push({ level: at.level, x: at.x + v.dx, y: at.y + v.dy });
  }
  return spots.length > 0 ? spots : [at];
}

function near(sim: Sim, a: Character, b: Character): boolean {
  if (a.level !== b.level || Math.hypot(a.x - b.x, a.y - b.y) > REACH) return false;
  return sim.world.sees(a.level, a.x, a.y, b.x, b.y);
}

/** Changes how two people stand with each other, both ways (docs/design.md section 4.8). */
export function bond(a: Character, b: Character, amount: number, back = amount): void {
  const ab = a.relations[b.id];
  const ba = b.relations[a.id];
  if (ab) ab.affinity = moved(ab.affinity, amount);
  if (ba) ba.affinity = moved(ba.affinity, back * (back < 0 && hasQuirk(b, 'grudge-holder') ? 1.5 : 1));
}

/** Warmth is slow to build the warmer it already is; a row cuts just as deep at any height. */
function moved(affinity: number, amount: number): number {
  const scaled = amount > 0 ? amount * Math.max(0.1, 1 - Math.max(0, affinity) / 110) : amount;
  return Math.max(-100, Math.min(100, affinity + scaled));
}

/** Sets one character off towards another to do something to them. False if they cannot be got at. */
export function startSocial(sim: Sim, c: Character, other: Character, action: ActionDef, commanded: boolean, why: string): boolean {
  if (other === c || other.pose.asleep || other.activity === 'on-stairs') return false;
  const at = tileOf(other);
  if (sim.world.roomAtTile(at.level, at.x, at.y)?.bathroom) return false;
  if (!near(sim, c, other) && !startWalk(sim.world, c, spotsBeside(sim.world, at), null, QUIET)) return false;
  c.task = newTask(action, { person: other.id, commanded, why, funFactor: staleness(c, `social.${action.id}`) });
  c.linger = 0;
  c.wandering = false;
  hold(sim, other, 3 * TICKS_PER_GAME_MINUTE);
  return true;
}

/** Someone with nothing in hand waits for the one coming over. */
function hold(sim: Sim, other: Character, ticks: number): void {
  if (other.task || other.meltdown) return;
  if (other.wandering) {
    stopWalking(other);
    other.wandering = false;
    other.linger = 0;
  }
  if (other.route.length === 0) other.idleUntil = Math.max(other.idleUntil, sim.tick + ticks);
}

export function continueSocial(sim: Sim, c: Character, task: Task, action: ActionDef): void {
  const other = sim.characters[task.person!]!;
  const at = tileOf(other);
  // Asleep, or gone to the bathroom: that is the end of it. Nobody is followed in there.
  if (other.pose.asleep || sim.world.roomAtTile(at.level, at.x, at.y)?.bathroom) {
    endTask(sim, c, false);
    return;
  }
  const close = near(sim, c, other);

  if (task.phase === 'going') {
    if (c.route.length > 0 || c.wait > 0 || c.activity !== 'idle') {
      if (close) stopWalking(c);
      else return;
    }
    if (!close) {
      // They moved on. Go after them, a few times.
      if (++task.tries > MAX_TRIES || other.activity === 'on-stairs' || !startWalk(sim.world, c, spotsBeside(sim.world, at), null, QUIET)) {
        endTask(sim, c, false);
        c.idleUntil = sim.tick + 2 * TICKS_PER_GAME_MINUTE;
      }
      return;
    }
    if (c.activity !== 'idle') return;
    task.phase = 'doing';
    c.pose = { kind: 'use', on: null, asleep: false };
    face(c, other);
    sim.record('started', c, `${c.name} is ${action.doing.replace('{name}', other.name)}.`, {});
    if (SPOKEN.has(action)) openTalk(sim, c, other, action);
    return;
  }

  if (!close) {
    // The other walked off in the middle of it.
    endTask(sim, c, task.ticksLeft <= task.totalTicks / 2);
    return;
  }
  hold(sim, other, 2);
  if (!other.task && other.route.length === 0) face(other, c);
  // In words, it lasts as long as there is something to say; what it does for them is the same either way.
  const talk = talkOf(sim, c);
  const spoken = talk !== null && talk.a === c.id;
  if (spoken && !stepTalk(sim, talk)) {
    const turns = talk.turns;
    closeTalk(sim, talk);
    endTask(sim, c, turns >= 2 || action !== CHAT);
    return;
  }
  const nominal = action.minutes * TICKS_PER_GAME_MINUTE;
  for (const need of NEEDS) {
    const amount = action.effects[need];
    if (!amount || task.ticksLeft <= 0) continue;
    let delta = amount / nominal;
    if (amount > 0 && need === 'fun') delta *= task.funFactor;
    c.needs[need] = clampNeed(c.needs[need] + delta);
    // Company is company for both, when it is friendly.
    if (need === 'social' && amount > 0 && action !== ROW) other.needs.social = clampNeed(other.needs.social + delta);
  }
  if (!spoken && (!other.react || other.react.until < sim.tick + 20)) other.react = { icon: REACTIONS[action.id] ?? action.icon, until: sim.tick + 40 };
  if (task.ticksLeft > 0) task.ticksLeft--;
  if (!spoken && task.ticksLeft <= 0) endTask(sim, c, true);
}

function face(c: Character, other: Character): void {
  const dx = other.x - c.x;
  const dy = other.y - c.y;
  if (Math.hypot(dx, dy) > 1e-9) c.heading = Math.atan2(dx, dy);
}

/** What is left behind when something done to a person has run its course. */
export function finishSocial(sim: Sim, c: Character, other: Character, action: ActionDef): void {
  const key = `social.${action.id}`;
  c.recent[key] = (c.recent[key] ?? 0) + 1;
  const a = c.name;
  const b = other.name;
  if (action === CHAT) {
    // Company is company for both: neither is in a hurry for the next chat.
    other.recent[key] = (other.recent[key] ?? 0) + 0.5;
    bond(c, other, 1);
    relieve(c, 3);
    relieve(other, 3);
    // Talking passes on what each knows of the house (section 7): in words if there are any, silently if not.
    if (!sim.lang) shareNews(sim, c, other);
    for (const [who, whom] of [[c, other], [other, c]] as const) experience(sim, who, 'chat', c.id, whom.id, 3, '');
    sim.record('chat', c, `${a} had a chat with ${b}.`, { person: other.id });
  } else if (action === HUG) {
    bond(c, other, 2);
    relieve(c, 8);
    relieve(other, 8);
    react(sim, other, '🤗');
    // Teens are embarrassed by hugs in front of others (section 4.9).
    for (const who of [c, other]) if (who.stage === 'teen' && witnesses(sim, who).length > 1) addShame(who, 6);
    // A hug that mends something or holds someone up is worth telling of; the everyday ones are not.
    const relation = other.relations[c.id];
    const mends = relation !== undefined && relation.affinity < NATURAL_AFFINITY[relation.role];
    // A hug from the one who wronged them settles it.
    const madeUp = settleWith(sim, other, c, 'made-up');
    const needed = madeUp || mends || other.mood < -20 || other.stress > 50 || other.sick !== null;
    const text = `${a} gave ${b} a hug.`;
    experience(sim, other, 'hug', c.id, other.id, needed ? 24 : 6, text);
    experience(sim, c, 'hug', c.id, other.id, 6, text);
    sim.record(needed ? 'hug' : 'cuddle', c, text, { person: other.id });
  } else if (action === ROW) {
    bond(c, other, -7, -9);
    addStress(sim, c, 5);
    addStress(sim, other, 12);
    addMoodlet(sim, c, { id: `row-${other.id}`, label: `had a row with ${b}`, value: -6, hours: 4 });
    addMoodlet(sim, other, { id: `row-${c.id}`, label: `had a row with ${a}`, value: -8, hours: 4 });
    react(sim, other, '💢', 3);
    for (const who of witnesses(sim, c)) if (who !== other) addStress(sim, who, 3);
    const text = `${a} and ${b} had a row.`;
    // Whoever starts a row over a wrong done to them has paid it back, and the other knows they had it coming.
    const paidBack = settleWith(sim, c, other, 'paid-back');
    if (paidBack) experience(sim, other, 'row', c.id, other.id, -22, text);
    else wronged(sim, other, c, 'row', -30, text);
    experience(sim, c, 'row', c.id, other.id, -22, text);
    sim.record('row', c, text, { person: other.id });
  } else if (action === PRANK) {
    const laughs = other.personality.playfulness >= 60 && other.stress < 50 && (other.relations[c.id]?.affinity ?? 0) >= 0;
    const how = playPrank(sim, c, other, laughs);
    if (laughs) {
      bond(c, other, 2);
      other.needs.fun = clampNeed(other.needs.fun + 8);
      react(sim, other, '😂', 3);
      const text = `${a} ${how}. ${b} laughed.`;
      settleWith(sim, c, other, 'paid-back');
      for (const who of [c, other]) experience(sim, who, 'prank', c.id, other.id, 10, text);
      sim.record('prank', c, text, { person: other.id });
    } else {
      bond(c, other, 0, -5);
      addStress(sim, other, 10);
      addMoodlet(sim, other, { id: 'pranked', label: `was the butt of ${a}'s prank`, value: -4, hours: 2 });
      react(sim, other, '😠', 3);
      const text = `${a} ${how}. ${b} did not find it funny.`;
      const paidBack = settleWith(sim, c, other, 'paid-back');
      if (paidBack) experience(sim, other, 'prank', c.id, other.id, -22, text);
      else wronged(sim, other, c, 'prank', -35, text);
      sim.record('prank', c, text, { person: other.id });
    }
  } else if (action === COMFORT) {
    bond(c, other, 3, 5);
    relieve(other, 15);
    if (other.meltdown) other.meltdown.until -= 30 * TICKS_PER_GAME_MINUTE;
    addMoodlet(sim, other, { id: 'comforted', label: `was looked after by ${a}`, value: 5, hours: 3 });
    react(sim, other, '🥲', 3);
    const text = `${a} comforted ${b}.`;
    settleWith(sim, other, c, 'made-up');
    experience(sim, other, 'comfort', c.id, other.id, other.sick ? 50 : 40, text);
    experience(sim, c, 'comfort', c.id, other.id, 8, text);
    sim.record('comfort', c, text, { person: other.id });
  } else if (action === SORRY) {
    const accepted = settleWith(sim, other, c, 'apology');
    bond(c, other, 2, accepted ? 5 : 1);
    relieve(c, 4);
    relieve(other, accepted ? 6 : 1);
    react(sim, other, accepted ? '🙂' : '🤨', 2);
    sim.record('sorry', c, `${a} said sorry to ${b}.`, { person: other.id });
  }
}
