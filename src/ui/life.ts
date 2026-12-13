import type { Character } from '../sim/agent/character.ts';
import { dateAtTick, formatClock } from '../sim/core/calendar.ts';
import { CHALLENGES, challengeText } from '../sim/family/challenges.ts';
import { choresDone, choresOf } from '../sim/family/chores.ts';
import { eveningText } from '../sim/family/curfew.ts';
import { SKILLS, isGreatDay } from '../sim/family/growth.ts';
import { householdMoney } from '../sim/family/week.ts';
import { NOTABLE, type EventKind, type Sim, type SimEvent } from '../sim/sim.ts';
import { carried } from '../sim/things/items.ts';
import { CHRONICLE_ICONS } from './chronicle.ts';

/**
 * Words and small sums for the parts of the page that came with the full
 * week (docs/design.md sections 2, 10.1 and 12): money, the weather indoors
 * and out, skills, challenges, alerts, the first hints. Nothing here touches
 * the page or the simulation; it only reads.
 */

/** "1 240" */
export function money(amount: number): string {
  return String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** For the top bar: everything the family has, in the bank and in every pocket and jar. */
export function moneyLine(sim: Sim): string {
  return `💰 ${money(householdMoney(sim))}`;
}

/** For the Inspector: what they carry, and what is in the bank (the grown-ups' business). */
export function pocketLine(sim: Sim, c: Character): string {
  const cash = carried(sim, c).reduce((sum, item) => sum + item.cash, 0);
  const pocket = `${money(cash)} in ${c.sex === 'f' ? 'her' : 'his'} pocket`;
  return c.stage === 'adult' ? `💰 ${pocket} · ${money(sim.family.bank)} in the bank` : `💰 ${pocket}`;
}

export interface Badge {
  icon: string;
  title: string;
}

/** What is up with the house itself just now. */
export function houseBadges(sim: Sim): Badge[] {
  const family = sim.family;
  const badges: Badge[] = [];
  const until = (tick: number): string => formatClock(dateAtTick(tick));
  if (family.fires.length > 0) badges.push({ icon: '🔥', title: family.brigade !== 0 ? 'Fire! The brigade is on its way.' : 'Fire!' });
  if (family.powerOut > sim.tick) badges.push({ icon: '🕯️', title: `The power is out until about ${until(family.powerOut)}` });
  if (family.storm > sim.tick) badges.push({ icon: '⛈️', title: `A storm, until about ${until(family.storm)}` });
  return badges;
}

/** Every skill worth showing: cooking and handiness always, the rest once there is something to show. */
export function skillRows(c: Character): { label: string; value: number }[] {
  return SKILLS.filter((skill) => skill === 'cooking' || skill === 'handiness' || c.skills[skill] >= 0.1).map((skill) => ({
    label: skill.charAt(0).toUpperCase() + skill.slice(1),
    value: Math.round(c.skills[skill] * 10) / 10,
  }));
}

/** Passing states that came with the week, for the Inspector's list of conditions. */
export function lifeConditions(sim: Sim, c: Character): string[] {
  const lines: string[] = [];
  if (isGreatDay(sim, c)) lines.push('🌞 One of those days when everything works');
  if (c.fire) lines.push(c.fire.role === 'fight' ? '🧯 Fighting the fire' : c.fire.role === 'freeze' ? '😱 Frozen at the sight of the fire' : c.fire.role === 'watch' ? '😮 Watching the fire' : '🏃 Getting out of the house');
  if (c.forbidden?.punished) lines.push('⛔ No screens, as a punishment');
  if (c.grounded > sim.tick) lines.push(`🚪 Grounded until ${dateAtTick(c.grounded).weekday}`);
  const evening = eveningText(sim, c);
  if (evening) lines.push(`🌆 ${evening.charAt(0).toUpperCase()}${evening.slice(1)}`);
  // Today's chores, as the rota has them (section 10).
  const clock = (tick: number): string => formatClock(dateAtTick(tick));
  for (const { chore, def } of choresOf(sim, c)) {
    if (chore.state === 'open') lines.push(chore.claimed ? `🧼 Says ${def.name} ${/s$/.test(def.name) ? 'are' : 'is'} done` : `🧹 Has ${def.name} today${sim.tick >= chore.from ? ', due' : ''} by ${clock(chore.until)}`);
    else if (chore.state === 'done') lines.push(chore.doneBy === c.id ? `✅ Did ${def.name}` : `🧹 Had ${def.name}; ${sim.characters[chore.doneBy!]!.name} did ${/s$/.test(def.name) ? 'them' : 'it'}`);
    else if (chore.state === 'skipped') lines.push(`🧹 Left ${def.name} undone`);
  }
  for (const chore of sim.family.rota) {
    if (chore.who !== c.id || chore.cover === null || chore.state !== 'open') continue;
    const def = sim.life?.chores?.find((d) => d.id === chore.id);
    if (def) lines.push(`🧹 Doing ${def.name} for ${sim.characters[chore.cover]!.name}`);
  }
  if (sim.life?.chores && choresDone(sim, c) > 0) lines.push(`🧺 ${choresDone(sim, c)} ${choresDone(sim, c) === 1 ? 'chore' : 'chores'} done this week`);
  return lines;
}

/** Last night's dream, as far as they still have it, for the Mind page. */
export function dreamLines(c: Character): string[] {
  const dream = c.dream;
  if (dream && dream.text) return [`${dream.icon} ${c.pose.asleep ? 'Dreaming' : 'Dreamt'}: ${dream.text}`];
  const memory = [...c.recall.memories].reverse().find((m) => m.what === 'dream');
  return memory?.text ? [`💭 ${memory.text}`] : [];
}

export interface ChallengeRow {
  id: string;
  title: string;
  text: string;
  /** "Tuesday 19:15", once it is met. */
  met: string | null;
}

export function challengeRows(sim: Sim): ChallengeRow[] {
  return CHALLENGES.map((def) => {
    const tick = sim.family.challenges[def.id];
    const date = tick === undefined ? null : dateAtTick(tick);
    return { id: def.id, title: def.title, text: challengeText(sim, def), met: date ? `${date.weekday} ${formatClock(date)}` : null };
  });
}

// ---------------------------------------------------------------------------
// Favourites and alerts (section 2)
// ---------------------------------------------------------------------------

export type Mark = 'favourite' | 'villain';

/** The people strip: favourites first, then the rest, then the villains; each group in the family's own order. */
export function listOrder(count: number, marks: Readonly<Record<number, Mark>>): number[] {
  const rank = (id: number): number => (marks[id] === 'favourite' ? 0 : marks[id] === 'villain' ? 2 : 1);
  return Array.from({ length: count }, (_, id) => id).sort((a, b) => rank(a) - rank(b) || a - b);
}

/** What everyone is told of, marked or not. */
const BIG: ReadonlySet<EventKind> = new Set<EventKind>(['fire', 'brigade', 'fire-out', 'meltdown', 'scuffle', 'director', 'challenge', 'short', 'locked-out']);

export interface Alert {
  icon: string;
  text: string;
  /** Who to show when it is clicked. */
  character: number;
  big: boolean;
}

/** Whether something that just happened is worth a card on the screen: the big things always, and anything the Chronicle keeps about someone the player has marked. */
export function alertFor(event: SimEvent, marks: Readonly<Record<number, Mark>>): Alert | null {
  const big = BIG.has(event.kind);
  const marked = marks[event.character] !== undefined || (event.person !== undefined && marks[event.person] !== undefined);
  if (!big && !(marked && NOTABLE.has(event.kind))) return null;
  return { icon: CHRONICLE_ICONS[event.kind] ?? '•', text: event.text, character: event.character, big };
}

// ---------------------------------------------------------------------------
// The photo album (section 2)
// ---------------------------------------------------------------------------

/** Moments worth a picture. */
const PHOTO: ReadonlySet<EventKind> = new Set<EventKind>(['fire', 'meltdown', 'scuffle', 'ritual', 'great-day', 'prank', 'hug', 'challenge', 'sleep-talk', 'caught', 'accident', 'climbed-in', 'skill', 'dream-told']);
/** Game hours between two pictures of the same kind of moment: an album, not a film. */
export const PHOTO_GAP_HOURS = 6;

export function worthPhoto(event: SimEvent): boolean {
  return PHOTO.has(event.kind);
}

/** "Tuesday 19:15 · The whole family sat down to dinner together." */
export function photoCaption(tick: number, text: string): string {
  const date = dateAtTick(tick);
  return `${date.weekday} ${formatClock(date)} · ${text}`;
}

// ---------------------------------------------------------------------------
// The first minutes (section 2)
// ---------------------------------------------------------------------------

export interface HintProgress {
  /** Somebody is picked, or has been. */
  picked: boolean;
  /** An order has been given. */
  ordered: boolean;
  /** The Voice has said something that was not so. */
  lied: boolean;
}

export const HINTS: readonly { title: string; text: string }[] = [
  { title: 'Meet the family', text: 'Click one of them, or press 1 to 4. A panel opens with what is on their mind.' },
  { title: 'Give an order', text: 'Right-click a thing, the fridge or the TV, and choose what the picked person should do with it.' },
  { title: 'Now tell a lie', text: 'Press Enter and speak as the Voice: type "The fridge is empty" and press Enter again. Or right-click the fridge and pick one of the "Tell … that it" lines. They believe you. For now.' },
];

/** What the game has seen the player do so far. */
export function hintProgress(sim: Sim, picked: boolean): HintProgress {
  const log = sim.family.voiceLog;
  return { picked, ordered: log.some((a) => a.kind === 'command'), lied: log.some((a) => a.kind === 'lie') };
}

/** Which hint to show: one at a time, each once the one before it is done. Null when there is nothing left to say. */
export function nextHint(progress: HintProgress): number | null {
  if (progress.lied) return null;
  if (!progress.picked && !progress.ordered) return 0;
  if (!progress.ordered) return 1;
  return 2;
}
