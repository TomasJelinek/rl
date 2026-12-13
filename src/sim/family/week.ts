/**
 * The week (docs/design.md section 10 and 10.1): work and school off the
 * lot, with what the day sent home; wages, bills, pocket money and the
 * shopping; dinner at half past six, film night and Sunday breakfast; and
 * bedtimes a parent sees to.
 *
 * All of it is data (`LifeData`), and a game without that data runs as it
 * did before: nobody leaves, and the fridge fills itself every morning.
 */
import type { Character } from '../agent/character.ts';
import { bedHours } from '../agent/character.ts';
import { addShame, addStress, react, relieve, witnesses } from '../agent/feelings.ts';
import { addMoodlet, endTask, startTask } from '../agent/life.ts';
import { NEEDS, clampNeed } from '../agent/needs.ts';
import { QUIET, startWalk, stopWalking } from '../agent/walk.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE, dateAtTick } from '../core/calendar.ts';
import { faceFear, forgetEmpty } from '../mind/mind.ts';
import { remember } from '../mind/memory.ts';
import { caughtLying, lies } from '../mind/secrets.ts';
import type { Thought } from '../mind/thought.ts';
import { person } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { speak } from '../talk/speech.ts';
import type { TilePos, WorldObject } from '../world/types.ts';
import { challengeDinner } from './challenges.ts';
import { cookToday, cooked, dueChore, updateChores, type Chore, type ChoreDef } from './chores.ts';
import { backFromTown, clockOf, updateCurfew, type EveningsDef } from './curfew.ts';
import { blockedNow, type Fire } from './director.ts';
import { isGreatDay } from './growth.ts';

const MINUTE = TICKS_PER_GAME_MINUTE;
const HOUR = TICKS_PER_GAME_HOUR;

/** A job or a school: which days, and from when to when (hours of the day). */
export interface JobDef {
  kind: 'work' | 'school';
  /** "the garage", "the hospital", "school": after "left for". */
  place: string;
  /** By weekday (0 is Monday): [from, to]. A day not listed is a day off. */
  hours: Record<number, [number, number]>;
  /** Paid on Friday. */
  wage?: number;
  /** What a full day of it adds to Stress. */
  stress: number;
}

/** Something the family does together at a set time (section 10). */
export interface RitualDef {
  id: string;
  /** After "to": "dinner", "film night", "Sunday breakfast". */
  name: string;
  kind: 'meal' | 'film';
  days: number[];
  /** The hour it starts, e.g. 18.5. */
  at: number;
  minutes: number;
}

export interface LifeData {
  /** Where the lot ends: they walk off it here, and come back here. */
  exit: TilePos;
  /** By first name. */
  jobs: Record<string, JobDef>;
  /** What is in the account to begin with. */
  bank: number;
  /** Paid every Monday. */
  bills: number;
  /** Paid on Saturday, by first name. */
  pocketMoney: Record<string, number>;
  /** What one portion in the fridge costs. */
  foodPrice: number;
  rituals: RitualDef[];
  /** How often the Director acts: 0 calm, 1 chaotic (section 12). */
  director: number;
  /** The chores the parents hand out (family/chores.ts). Without them there is no rota. */
  chores?: ChoreDef[];
  /** The teenager's evenings out, and the curfew (family/curfew.ts). */
  evenings?: EveningsDef;
}

export interface Away {
  kind: 'work' | 'school' | 'shop' | 'out';
  place: string;
  since: number;
  until: number;
  late: boolean;
  /** Out without leave, and not by the door. */
  sneaked?: boolean;
}

export interface Outing {
  kind: 'work' | 'school' | 'shop' | 'out';
  place: string;
  /** When they will be back. */
  back: number;
  /** After this they are late. */
  leaveBy: number;
  /** When to try the way out again, if there was none. */
  retry: number;
}

export interface RitualState {
  id: string;
  /** The tick it starts at. */
  start: number;
  cook: number | null;
  ready: boolean;
  /** Since when the cooking has been going on. */
  prep: number;
  called: number[];
  /** Who sat down to it. */
  came: number[];
  /** Away at the time: nobody holds that against them. */
  excused: number[];
  /** Whether everyone has been called once. */
  announced: boolean;
  /** How often a cook has been looked for. */
  tries: number;
  done: boolean;
}

/** One thing the Voice did, for the challenges (section 12). */
export interface VoiceAct {
  tick: number;
  kind: 'command' | 'lie' | 'truth' | 'judge' | 'tamper';
  who: number | null;
  /** The action ordered, if it was an order to do something. */
  action?: string;
}

/** What the household as a whole is in the middle of. Plain data: it is saved as it stands. */
export interface FamilyState {
  bank: number;
  /** Wage rises earned, by character id, as a factor. */
  raises: Record<number, number>;
  ritual: RitualState | null;
  /** When someone last went out for food because there was none. */
  shopTried: number;
  /** The trouble budget (section 12): what has gone wrong lately, fading. */
  trouble: number;
  /** Since when life has been quiet. */
  quietSince: number;
  /** The last thing the Director sent, so that it is not sent twice running. */
  lastEvent: string;
  /** Until when the power is out and the storm lasts; 0 for neither. */
  powerOut: number;
  storm: number;
  fires: Fire[];
  /** Who set it going, and whether anyone has shouted. */
  fireBy: number | null;
  fireAlarm: boolean;
  /** When the fire brigade arrives, or 0. */
  brigade: number;
  voiceLog: VoiceAct[];
  /** Challenges met, by id: the tick it was done. */
  challenges: Record<string, number>;
  /** Since when parent and teen have been at odds, or -1 (the reconciling challenge). */
  oddsSince: number;
  /** How often the Director acts: 0 calm, 1 chaotic. The slider in the settings. */
  director: number;
  /** Two who are about to come to blows. */
  scuffle: [number, number] | null;
  /** Who put the fire out. */
  fireFought: number | null;
  /** Today's chores as they were handed out, and the day they are for (family/chores.ts). */
  rota: Chore[];
  rotaDay: number;
  /** This week, by character id: chores given on the rota, jobs done about the house (on the rota or not), and chores left undone. */
  choresGiven: Record<number, number>;
  choresDone: Record<number, number>;
  choresSkipped: Record<number, number>;
}

export function newFamily(life: LifeData | null): FamilyState {
  return { bank: life?.bank ?? 0, raises: {}, ritual: null, shopTried: -HOUR * 24, trouble: 0, quietSince: 0, lastEvent: '', powerOut: 0, storm: 0, fires: [], fireBy: null, fireAlarm: false, brigade: 0, voiceLog: [], challenges: {}, oddsSince: -1, director: life?.director ?? 0.5, scuffle: null, fireFought: null, rota: [], rotaDay: -1, choresGiven: {}, choresDone: {}, choresSkipped: {} };
}

/** Far from everything: out of sight, out of earshot, out of reach. */
const NOWHERE = -1000;

export function atHome(c: Character): boolean {
  return c.away === null;
}

/** Up and about, at home, and in their right mind. */
function about(c: Character): boolean {
  return c.away === null && !c.pose.asleep && !c.meltdown;
}

function tickOfHour(sim: Sim, hour: number): number {
  const dayStart = sim.tick - (sim.tick % TICKS_PER_DAY);
  // The day of the clock starts at midnight; the day of the ticks at six.
  const h = hour < 6 ? hour + 24 : hour;
  return dayStart + Math.round((h - 6) * HOUR);
}

function jobOf(sim: Sim, c: Character): JobDef | null {
  return sim.life?.jobs[c.name] ?? null;
}

/** Today's hours at work or school, or null on a day off. */
export function shiftToday(sim: Sim, c: Character): [number, number] | null {
  return jobOf(sim, c)?.hours[sim.date.weekdayIndex] ?? null;
}

function short(c: Character, act: Thought['act'], kind: string, tone: Thought['tone'] = 'neutral'): Thought {
  return { act, kind, tone, content: { subject: person(c.id), verb: 'be' } };
}

function say(sim: Sim, c: Character, thoughts: Thought[], to: Character | null = null): void {
  if (sim.lang && about(c)) speak(sim, c, thoughts, to ? { to } : {});
}

/** The household's money: the account, and every coin in a wallet, a purse, a jar or a piggy bank. */
export function householdMoney(sim: Sim): number {
  return sim.family.bank + sim.items.reduce((sum, item) => sum + item.cash, 0);
}

// ---------------------------------------------------------------------------
// Leaving and coming home
// ---------------------------------------------------------------------------

/** Off the lot. `slipped` is what the log says of somebody who did not leave by the door. */
export function goAway(sim: Sim, c: Character, outing: Outing, slipped: string | null = null): void {
  const late = sim.tick > outing.leaveBy;
  if (c.task) endTask(sim, c, false);
  stopWalking(c);
  c.outing = null;
  c.quest = null;
  c.away = { kind: outing.kind, place: outing.place, since: sim.tick, until: outing.back, late };
  if (slipped !== null) c.away.sneaked = true;
  c.x = NOWHERE;
  c.y = NOWHERE;
  c.prevX = c.x;
  c.prevY = c.y;
  c.saying = null;
  c.react = null;
  // Whoever was on the way over to them has nobody to go to; whoever was in the middle of something with them has had most of it, or not.
  for (const other of sim.characters) {
    const task = other.task;
    if (other === c || !task || task.person !== c.id) continue;
    const going = task.phase === 'going';
    endTask(sim, other, !going && task.ticksLeft <= task.totalTicks / 2);
    if (going) other.idleUntil = sim.tick + 2 * MINUTE;
  }
  // What they were about to say, or be told, goes unsaid.
  for (let i = sim.cues.length - 1; i >= 0; i--) if (sim.cues[i]!.speaker === c.id || sim.cues[i]!.to === c.id) sim.cues.splice(i, 1);
  if (slipped !== null) sim.record('slipped-out', c, slipped, {});
  else sim.record('left', c, `${c.name} left for ${outing.place}${late ? ', late' : ''}.`, {});
}

function comeHome(sim: Sim, c: Character): void {
  const away = c.away!;
  // Whoever went out the back way comes in the back way: straight to their own room.
  const bed = away.sneaked && c.bed !== null ? sim.world.objects[c.bed]! : null;
  const exit = bed?.useTiles[0] ?? sim.life!.exit;
  c.away = null;
  c.level = exit.level;
  c.height = exit.level;
  c.prevHeight = exit.level;
  c.x = exit.x + 0.5;
  c.y = exit.y + 0.5;
  c.prevX = c.x;
  c.prevY = c.y;
  c.route = [];
  c.goal = null;
  c.activity = 'idle';
  c.idleUntil = sim.tick;
  if (away.kind === 'out') {
    backFromTown(sim, c, away);
    return;
  }
  const hours = (sim.tick - away.since) / HOUR;
  const job = jobOf(sim, c);
  if (away.kind === 'shop') {
    c.needs.energy = clampNeed(c.needs.energy - 4 * hours);
    restock(sim, c, sim.date.weekdayIndex === 5);
    return;
  }
  // A day out: tired, fed at midday, and with people all day long.
  c.needs.energy = clampNeed(Math.max(30, c.needs.energy - (away.kind === 'work' ? 3.5 : 3) * hours));
  // They ate at midday and saw to themselves: nobody comes home bursting or starving, only a little bored.
  c.needs.hunger = 60;
  c.needs.thirst = 75;
  c.needs.bladder = 70;
  c.needs.bowel = Math.max(c.needs.bowel, 55);
  c.needs.hygiene = clampNeed(Math.max(35, c.needs.hygiene - 2 * hours));
  c.needs.fun = clampNeed(Math.max(35, c.needs.fun - (away.kind === 'work' ? 1 : 1.5) * hours));
  c.needs.social = Math.max(c.needs.social, 65);
  // The day takes it out of them; the hours themselves let some of it go again.
  relieve(c, hours);
  addStress(sim, c, ((job?.stress ?? 5) * hours) / 8 + (away.late ? 5 : 0));
  const friday = sim.date.weekdayIndex === 4;
  let news = '';
  if (away.kind === 'work') {
    news = workNews(sim, c, away.late);
    // On the way home, if the fridge is getting empty.
    if (shoppingNeeded(sim, 0.5)) restock(sim, c, false);
  } else {
    news = schoolNews(sim, c);
    if (c.stage === 'teen') c.homework = 'due';
  }
  if (friday) addMoodlet(sim, c, { id: 'friday', label: 'the week is over', value: 5, hours: 8 });
  sim.record('came-home', c, `${c.name} came home from ${away.place}.${news ? ` ${news}` : ''}`, {});
}

/** What the day at work sent home (section 10). */
function workNews(sim: Sim, c: Character, late: boolean): string {
  const roll = sim.rng.next();
  const his = c.sex === 'f' ? 'her' : 'his';
  if (roll < (late ? 0.4 : 0.07)) {
    addStress(sim, c, 14);
    addMoodlet(sim, c, { id: 'boss', label: 'had a row with the boss', value: -8, hours: 6 });
    sim.record('work', c, `${c.name} had a row with ${his} boss today.`, {});
    return 'It was a bad day.';
  }
  if (roll < 0.11) {
    sim.family.bank += 60;
    addMoodlet(sim, c, { id: 'bonus', label: 'got a bonus', value: 8, hours: 12 });
    sim.record('work', c, `${c.name} came home with a bonus of 60.`, {});
    return '';
  }
  if (roll < 0.13) {
    sim.family.raises[c.id] = Math.round((sim.family.raises[c.id] ?? 1) * 110) / 100;
    addMoodlet(sim, c, { id: 'promoted', label: 'was promoted', value: 14, hours: 48 });
    sim.record('work', c, `${c.name} was promoted. The wages go up.`, {});
    return '';
  }
  if (roll < 0.17) {
    addStress(sim, c, 6);
    addMoodlet(sim, c, { id: 'lay-offs', label: 'heard a rumour of lay-offs', value: -6, hours: 24 });
    sim.record('work', c, `${c.name} heard a rumour of lay-offs at work.`, {});
    return '';
  }
  return '';
}

/** What the day at school sent home: a mark, a letter, a good time with friends. */
function schoolNews(sim: Sim, c: Character): string {
  const roll = sim.rng.next();
  if (roll < 0.25) {
    const good = sim.rng.next() < 0.2 + c.attributes.intelligence * 0.04 + c.attributes.willpower * 0.03 + (isGreatDay(sim, c) ? 0.3 : 0);
    c.report = { good, letter: false, tick: sim.tick, hidden: false };
    if (good) addMoodlet(sim, c, { id: 'mark', label: 'got a good mark', value: 6, hours: 8 });
    else {
      addMoodlet(sim, c, { id: 'mark', label: 'got a bad mark', value: -6, hours: 8 });
      addStress(sim, c, 6);
    }
    sim.record('school', c, `${c.name} came home with a ${good ? 'good' : 'bad'} mark.`, {});
    return '';
  }
  if (roll < 0.25 + (c.quirks.includes('prankster') ? 0.1 : 0.04)) {
    c.report = { good: false, letter: true, tick: sim.tick, hidden: false };
    addStress(sim, c, 5);
    sim.record('school', c, `${c.name} came home with a letter from the teacher.`, {});
    return '';
  }
  if (roll < 0.5) {
    c.needs.social = Math.max(c.needs.social, 85);
    addMoodlet(sim, c, { id: 'friends', label: 'had a good time with friends', value: 4, hours: 6 });
  }
  return '';
}

/** In the evening a parent looks at what came home from school: pleased, or not. A bad one may have been put out of sight. */
function readReports(sim: Sim): void {
  for (const child of sim.characters) {
    const report = child.report;
    if (!report || !atHome(child)) continue;
    const parent = sim.characters.find((p) => child.relations[p.id]?.role === 'parent' && about(p));
    if (!parent) continue;
    const her = child.sex === 'f' ? 'her' : 'his';
    const what = report.letter ? `the letter from ${child.name}'s teacher` : `${child.name}'s mark`;
    if (!report.good && !report.hidden && lies(sim, child)) {
      // Not tonight. It stays at the bottom of the schoolbag, if nobody looks.
      report.hidden = true;
      if (sim.rng.next() >= parent.attributes.perception * 0.06) continue;
      caughtLying(sim, parent, child, report.letter ? 'the letter from school' : `${her} mark`);
    }
    child.report = null;
    const relation = child.relations[parent.id];
    const back = parent.relations[child.id];
    if (report.good) {
      addMoodlet(sim, child, { id: 'report', label: '', value: 6, hours: 6 }, `${parent.name} was pleased with ${her} mark`);
      addMoodlet(sim, parent, { id: 'proud', label: '', value: 5, hours: 6 }, `proud of ${child.name}`);
      if (relation) relation.affinity = Math.min(100, relation.affinity + 3);
      if (back) back.affinity = Math.min(100, back.affinity + 3);
      sim.record('report', child, `${parent.name} saw ${what}, and was pleased.`, { person: parent.id });
      continue;
    }
    addStress(sim, child, 8);
    addShame(child, 8);
    addStress(sim, parent, 4);
    addMoodlet(sim, child, { id: 'report', label: '', value: -6, hours: 6 }, `${parent.name} read ${report.letter ? 'the letter from school' : `${her} school report`}`);
    if (relation) relation.affinity = Math.max(-100, relation.affinity - 3);
    react(sim, parent, '😠', 2);
    // The thing they dreaded (section 4.6).
    const fear = child.fears.find((f) => f.id === 'report');
    if (fear) faceFear(sim, child, fear, false);
    sim.record('report', child, `${parent.name} read ${what}. It was not a happy evening.`, { person: parent.id });
  }
}

/** One step of setting out: to the edge of the lot, and off it. Returns whether they are on their way. */
export function stepOuting(sim: Sim, c: Character): boolean {
  const outing = c.outing;
  if (!outing || !sim.life) return false;
  // Too late to go at all: an hour of the day left, or the shops given up on.
  if (outing.kind === 'shop' || outing.kind === 'out' ? sim.tick > outing.leaveBy : sim.tick >= outing.back - HOUR) {
    c.outing = null;
    // The shopping is tried again within the hour.
    if (outing.kind === 'shop') sim.family.shopTried = sim.tick - 2 * HOUR;
    // No way out of the house: the evening is spent in.
    else if (outing.kind === 'out') c.evening = null;
    else {
      addStress(sim, c, 10);
      sim.record('stayed-home', c, `${c.name} never got to ${outing.place} today.`, {});
      if (outing.kind === 'school') c.report = { good: false, letter: true, tick: sim.tick, hidden: false };
    }
    return false;
  }
  if (sim.tick < outing.retry) return false;
  const exit = sim.life.exit;
  if (c.level === exit.level && Math.floor(c.x) === exit.x && Math.floor(c.y) === exit.y) {
    goAway(sim, c, outing);
    return true;
  }
  if (startWalk(sim.world, c, [exit], null, QUIET)) return true;
  // No way out just now: a locked door and no key. They try again in a while.
  outing.retry = sim.tick + 5 * MINUTE;
  return false;
}

// ---------------------------------------------------------------------------
// Money and the shopping
// ---------------------------------------------------------------------------

function stores(sim: Sim): WorldObject[] {
  return sim.world.objects.filter((o) => (o.type.stock ?? 0) > 0);
}

function shoppingNeeded(sim: Sim, below: number): boolean {
  return stores(sim).some((o) => o.stock < o.type.stock! * below);
}

/** Back with the shopping: the stores are filled as far as the money goes. */
function restock(sim: Sim, c: Character, market: boolean): void {
  const price = sim.life!.foodPrice;
  let bought = 0;
  let wanted = 0;
  for (const store of stores(sim)) {
    const need = store.type.stock! - store.stock;
    wanted += need;
    const can = Math.max(0, Math.min(need, Math.floor(sim.family.bank / price)));
    store.stock += can;
    sim.family.bank -= can * price;
    bought += can;
    if (can > 0) for (const other of sim.characters) if (atHome(other)) forgetEmpty(other, store);
    // From the market, something nice as well.
    if (market && can > 0 && sim.family.bank >= 2 * price) {
      store.items.cake = Math.min(2, (store.items.cake ?? 0) + 1);
      sim.family.bank -= 2 * price;
    }
  }
  if (bought > 0) sim.record('shopped', c, `${c.name} came home with the shopping (${bought * price}).`, {});
  if (bought < wanted) {
    sim.record('short', c, `There was not enough money for the shopping.`, {});
    // Whoever is in hears of it.
    for (const adult of sim.characters) if (adult.stage === 'adult' && atHome(adult)) addMoodlet(sim, adult, { id: 'money', label: 'worried about money', value: -8, hours: 24 });
  }
}

function sendShopping(sim: Sim, market: boolean): boolean {
  const back = sim.tick + (market ? 100 : 70) * MINUTE;
  /** Whoever has to be off to work before the shopping would be home stays in. */
  const due = (c: Character): boolean => {
    const shift = shiftToday(sim, c);
    if (!shift) return false;
    const leave = tickOfHour(sim, shift[0]) - 30 * MINUTE;
    return leave >= sim.tick && leave <= back + 20 * MINUTE;
  };
  const adult = sim.characters.find((c) => c.stage === 'adult' && about(c) && !c.sick && c.outing === null && c.fire === null && !c.task?.commanded && c.quest === null && !due(c));
  if (!adult) return false;
  if (adult.task) endTask(sim, adult, false);
  adult.outing = { kind: 'shop', place: market ? 'the market' : 'the shop', back, leaveBy: sim.tick + 30 * MINUTE, retry: 0 };
  return true;
}

function payDay(sim: Sim): void {
  const date = sim.date;
  const life = sim.life!;
  const first = sim.characters[0]!;
  // Monday at ten: the bills.
  if (date.weekdayIndex === 0 && date.hour === 10) {
    if (sim.family.bank >= life.bills) {
      sim.family.bank -= life.bills;
      sim.record('bills', first, `The bills were paid: ${life.bills}.`, {});
    } else {
      sim.record('short', first, `There is not enough in the account for the bills.`, {});
      for (const adult of sim.characters) {
        if (adult.stage !== 'adult') continue;
        addMoodlet(sim, adult, { id: 'money', label: 'worried about money', value: -8, hours: 48 });
        if (atHome(adult)) addStress(sim, adult, 8);
      }
    }
  }
  // Friday at four: the wages, a day off sick or not.
  if (date.weekdayIndex === 4 && date.hour === 16) {
    for (const c of sim.characters) {
      const job = jobOf(sim, c);
      if (!job?.wage) continue;
      const wage = Math.round(job.wage * (sim.family.raises[c.id] ?? 1));
      sim.family.bank += wage;
      sim.record('wages', c, `${c.name}'s wages are in: ${wage}.`, {});
    }
  }
  // Saturday at nine: pocket money, unless it has been docked.
  if (date.weekdayIndex === 5 && date.hour === 9) {
    for (const child of sim.characters) {
      const sum = life.pocketMoney[child.name];
      if (!sum) continue;
      if ((sim.family.choresSkipped[child.id] ?? 0) >= 2) {
        sim.record('pocket-money', child, `No pocket money for ${child.name} this week: the chores were left undone.`, {});
        addMoodlet(sim, child, { id: 'docked', label: 'no pocket money this week', value: -5, hours: 12 });
        continue;
      }
      if (child.forbidden?.punished) {
        sim.record('pocket-money', child, `No pocket money for ${child.name} this week.`, {});
        addMoodlet(sim, child, { id: 'docked', label: 'no pocket money this week', value: -5, hours: 12 });
        continue;
      }
      const purse = sim.items.find((i) => i.owner === child.id && (i.kind === 'wallet' || i.kind === 'piggy'));
      if (!purse || sim.family.bank < sum) continue;
      sim.family.bank -= sum;
      purse.cash += sum;
      sim.record('pocket-money', child, `${child.name} got ${child.sex === 'f' ? 'her' : 'his'} pocket money: ${sum}.`, {});
      addMoodlet(sim, child, { id: 'pocket-money', label: 'got pocket money', value: 4, hours: 6 });
    }
  }
}

// ---------------------------------------------------------------------------
// Rituals
// ---------------------------------------------------------------------------

function did(c: Character, key: string, since: number): boolean {
  return c.lastDone !== null && c.lastDone.key === key && c.lastDone.tick >= since;
}

function doing(sim: Sim, c: Character, type: string, action: string): boolean {
  const task = c.task;
  return task !== null && task.action === action && task.object !== null && sim.world.objects[task.object]!.type.id === type;
}

/** The things of a type that can be used just now: whole, in their place, not on fire and not dead for want of power. */
function usable(sim: Sim, type: string): WorldObject[] {
  return sim.world.objects.filter((o) => o.type.id === type && !o.broken && !o.hidden && blockedNow(sim, o) === null);
}

/** Sets them to something at the nearest free object of a type. What they were at is put down only if there is one. */
function sendTo(sim: Sim, c: Character, type: string, actionId: string, why: string): boolean {
  const action = sim.catalog.find(type, actionId);
  if (!action) return false;
  const free = usable(sim, type)
    .filter((o) => type !== 'chair' || o.users.length === 0)
    .sort((a, b) => Math.abs(a.level - c.level) * 40 + Math.hypot(a.x - c.x, a.y - c.y) - (Math.abs(b.level - c.level) * 40 + Math.hypot(b.x - c.x, b.y - c.y)) || a.index - b.index);
  if (free.length === 0) return false;
  if (c.task) endTask(sim, c, false);
  for (const object of free) if (startTask(sim, c, object, action, false, why)) return true;
  return false;
}

/** Whether they can be called away from what they are at: not from an order, the bath or bed. */
function callable(sim: Sim, c: Character): boolean {
  if (!about(c) || c.outing !== null || c.fire !== null) return false;
  const task = c.task;
  if (!task) return true;
  if (task.commanded) return false;
  const object = task.object === null ? null : sim.world.objects[task.object]!;
  return !(object && sim.world.roomOf(object)?.bathroom);
}

function prepare(sim: Sim, ritual: RitualDef, start: number): void {
  const state: RitualState = { id: ritual.id, start, cook: null, ready: ritual.kind === 'film', prep: sim.tick, called: [], came: [], excused: [], announced: false, tries: 0, done: false };
  sim.family.ritual = state;
  if (ritual.kind === 'meal') findCook(sim, ritual, state);
}

/** How often a cook is looked for before the family gives up on a cooked dinner. */
const COOK_TRIES = 4;

/** Whoever has the cooking today, if they are free; otherwise whoever cooks best of those who are. Asked again, a few times, until somebody is at the stove. */
function findCook(sim: Sim, ritual: RitualDef, state: RitualState): void {
  state.cook = null;
  state.tries++;
  const turn = cookToday(sim);
  const rank = (c: Character): number => (c.id === turn ? 100 : 0) + (c.stage === 'adult' ? 10 : 0) + c.skills.cooking;
  const cooks = sim.characters
    .filter((c) => c.stage !== 'child' && callable(sim, c) && !c.sick && c.skills.cooking >= 1 && !NEEDS.some((need) => c.alarms[need]))
    .sort((a, b) => rank(b) - rank(a) || a.id - b.id);
  for (const cook of cooks) {
    if (!sendTo(sim, cook, 'stove', 'cook-dinner', `${ritual.name} for everyone`)) continue;
    state.cook = cook.id;
    return;
  }
}

function call(sim: Sim, ritual: RitualDef, state: RitualState): void {
  const first = !state.announced;
  // Called once; after that, every few minutes, whoever could not come at first.
  if (!first && sim.tick % (5 * MINUTE) !== 0) return;
  state.announced = true;
  for (const c of sim.characters) {
    if (state.called.includes(c.id)) continue;
    if (!atHome(c)) {
      if (first && !state.excused.includes(c.id)) state.excused.push(c.id);
      continue;
    }
    // A nap ends when dinner is called. A lie-in on a Sunday morning is left alone, for the short of sleep; and ill in bed is as good as away.
    const lieIn = c.pose.asleep && ritual.at < 12 && c.needs.energy < 70;
    if (first && (c.sick || lieIn)) state.excused.push(c.id);
    if (c.pose.asleep && !lieIn && !c.sick && !c.task?.commanded) endTask(sim, c, false);
    if (!callable(sim, c)) continue;
    const here = ritual.kind === 'meal' ? doing(sim, c, 'chair', 'eat-meal') : doing(sim, c, 'tv', 'watch');
    if (!here) {
      const went = ritual.kind === 'meal' ? sendTo(sim, c, 'chair', 'eat-meal', ritual.name) : sendTo(sim, c, 'tv', 'watch', ritual.name);
      if (!went) continue;
    }
    state.called.push(c.id);
  }
  if (first) {
    const caller = sim.characters.find((c) => c.id === state.cook) ?? sim.characters.find((c) => c.stage === 'adult' && about(c));
    if (caller) say(sim, caller, [short(caller, 'Inform', ritual.kind === 'meal' ? 'dinner' : 'film', 'warm')]);
  }
}

function judge(sim: Sim, ritual: RitualDef, state: RitualState): void {
  state.done = true;
  const came = sim.characters.filter((c) => state.came.includes(c.id));
  const missing = sim.characters.filter((c) => !came.includes(c) && !state.excused.includes(c.id));
  const first = came[0] ?? sim.characters[0]!;
  const superb = state.cook !== null && isGreatDay(sim, sim.characters[state.cook]!);
  if (came.length < 2) {
    sim.record('missed-ritual', first, `Nobody sat down to ${ritual.name} together.`, {});
    return;
  }
  for (const gone of missing) {
    sim.record('missed-ritual', gone, `${gone.name} did not come to ${ritual.name}.`, {});
    for (const c of came) {
      remember(c.recall, { tick: sim.tick, what: 'missed-ritual', actor: gone.id, target: c.id, where: null, weight: -5, source: 'own', text: `${gone.name} did not come to ${ritual.name}.` }, c.id);
      const relation = c.relations[gone.id];
      if (relation) relation.affinity = Math.max(-100, relation.affinity - 2);
    }
  }
  const full = missing.length === 0 && state.excused.length === 0 && came.length === sim.characters.length;
  for (const c of came) {
    // Sitting down together is what lets the day go.
    relieve(c, full ? 8 : 4);
    if (full) addMoodlet(sim, c, { id: `ritual-${ritual.id}`, label: '', value: 10, hours: 8 }, `the whole family at ${ritual.name}`);
    else if (missing.length === 0) addMoodlet(sim, c, { id: `ritual-${ritual.id}`, label: '', value: 4, hours: 4 }, `${ritual.name} together`);
    if (superb && ritual.kind === 'meal') addMoodlet(sim, c, { id: 'superb', label: 'a superb dinner', value: 8, hours: 6 });
    for (const other of came) {
      const relation = c.relations[other.id];
      if (relation && other !== c) relation.affinity = Math.min(100, relation.affinity + (full ? 2 : 1));
    }
  }
  if (full) {
    sim.record('ritual', first, `The whole family sat down to ${ritual.name} together.`, {});
    challengeDinner(sim, ritual);
  } else if (missing.length === 0) sim.record('ritual-part', first, `${came.map((c) => c.name).join(', ')} had ${ritual.name} together.`, {});
}

function updateRituals(sim: Sim): void {
  const life = sim.life!;
  const date = sim.date;
  const state = sim.family.ritual;
  if (state && !state.done) {
    const ritual = life.rituals.find((r) => r.id === state.id)!;
    const cook = state.cook === null ? null : sim.characters[state.cook]!;
    if (!state.ready && cook && did(cook, 'stove.cook-dinner', state.prep)) {
      state.ready = true;
      cooked(sim, cook);
    }
    // Nobody at the stove, or the cook was called away: somebody else, while there is still time.
    if (!state.ready && ritual.kind === 'meal' && sim.tick % (5 * MINUTE) === 0 && sim.tick < state.start && state.tries < COOK_TRIES && (!cook || !doing(sim, cook, 'stove', 'cook-dinner'))) findCook(sim, ritual, state);
    if (sim.tick >= state.start) {
      for (const c of sim.characters) {
        const there = ritual.kind === 'meal' ? doing(sim, c, 'chair', 'eat-meal') : doing(sim, c, 'tv', 'watch');
        if (there && c.task!.phase === 'doing' && !state.came.includes(c.id)) state.came.push(c.id);
      }
    }
    if (sim.tick >= state.start + ritual.minutes * MINUTE) judge(sim, ritual, state);
    else if (sim.tick >= state.start) {
      // Half an hour for the cook to finish, and for whoever was in the bath.
      if (ritual.kind === 'film' && state.came.length === 0 && usable(sim, 'tv').length === 0) {
        // Nothing to watch it on.
        state.done = true;
        sim.record('no-dinner', sim.characters[0]!, `No ${ritual.name}: ${sim.family.powerOut > sim.tick ? 'the power is out' : 'the TV is not working'}.`, {});
      } else if (state.ready && sim.tick <= state.start + 30 * MINUTE) call(sim, ritual, state);
      else if (!state.ready && sim.tick > state.start + 30 * MINUTE) {
        state.done = true;
        sim.record('no-dinner', sim.characters[0]!, `There was no ${ritual.name} today.`, {});
      }
    }
    return;
  }
  for (const ritual of life.rituals) {
    if (!ritual.days.includes(date.weekdayIndex)) continue;
    const start = tickOfHour(sim, ritual.at);
    const lead = ritual.kind === 'meal' ? 50 * MINUTE : 0;
    if (sim.tick !== start - lead) continue;
    prepare(sim, ritual, start);
    return;
  }
}

/** Whether a meal for everyone is on its way: then nobody cooks for themself. */
export function dinnerComing(sim: Sim): boolean {
  const state = sim.family.ritual;
  return state !== null && !state.done && state.cook !== null && sim.tick < state.start + 30 * MINUTE;
}

// ---------------------------------------------------------------------------
// House rules: bedtime (section 10)
// ---------------------------------------------------------------------------

/** When a child is to be in bed tonight: later before a day off. */
export function bedtime(sim: Sim, c: Character): number {
  const day = sim.date.weekdayIndex;
  return bedHours(c)[0] + (day === 4 || day === 5 ? 1.5 : 0);
}

function sendToBed(sim: Sim): void {
  const date = sim.date;
  const now = date.hour < 6 ? date.hour + 24 + date.minute / 60 : date.hour + date.minute / 60;
  for (const child of sim.characters) {
    if (child.stage === 'adult' || !about(child) || child.task?.commanded || child.outing || child.fire) continue;
    // Past four in the morning a child who is up is up early, not up late.
    if (now < bedtime(sim, child) + 0.25 || now >= 28) continue;
    // First the dishes, if they are theirs tonight; and whoever has just come in late hears about that first.
    const chore = dueChore(sim, child);
    if (chore && !chore.claimed) continue;
    if (child.evening?.state === 'home' && sim.tick - child.evening.back < 20 * MINUTE) continue;
    if (child.task && sim.catalog.find(sim.world.objects[child.task.object ?? -1]?.type.id ?? '', child.task.action)?.sleep) continue;
    const parent = witnesses(sim, child).find((p) => child.relations[p.id]?.role === 'parent' && !p.meltdown);
    if (!parent) continue;
    const bed = child.bed === null ? null : sim.world.objects[child.bed]!;
    const sleep = bed ? sim.catalog.find(bed.type.id, 'sleep') : null;
    if (!bed || !sleep) continue;
    say(sim, parent, [short(parent, 'Request', 'bed', child.bedCalls > 0 ? 'irritated' : 'neutral')], child);
    child.bedCalls++;
    // Told once, some argue. Told twice, they go.
    const goes = child.bedCalls >= 2 || sim.rng.next() < 0.35 + child.attributes.willpower * 0.05 + (child.relations[parent.id]?.trust ?? 50) / 400;
    if (!goes) {
      say(sim, child, [short(child, 'Refuse', 'not-yet', 'irritated')], parent);
      addStress(sim, parent, 2);
      sim.record('bedtime', child, `${parent.name} sent ${child.name} to bed. ${child.name} is not going yet.`, { person: parent.id });
      continue;
    }
    if (child.task) endTask(sim, child, false);
    if (startTask(sim, child, bed, sleep, false, `${parent.name} said so`)) {
      if (child.bedCalls >= 2) addMoodlet(sim, child, { id: 'sent-to-bed', label: 'sent to bed', value: -4, hours: 2 });
      sim.record('bedtime', child, `${parent.name} sent ${child.name} to bed.`, { person: parent.id });
    }
  }
}

// ---------------------------------------------------------------------------
// The minute and the hour
// ---------------------------------------------------------------------------

/** How the day of the week sits with them (section 10.1). */
function weekdayMood(sim: Sim): void {
  const date = sim.date;
  for (const c of sim.characters) {
    if (!jobOf(sim, c)) continue;
    if (date.weekdayIndex === 5 && date.hour === 8) addMoodlet(sim, c, { id: 'weekend', label: 'it is the weekend', value: 4, hours: 14 });
    const tomorrow = jobOf(sim, c)!.hours[(date.weekdayIndex + 1) % 7];
    if (date.weekdayIndex === 6 && date.hour === 18 && tomorrow) addMoodlet(sim, c, { id: 'monday', label: 'Monday tomorrow', value: -4, hours: 6 });
  }
}

/** Once a game minute: who gets up, who leaves, who comes home, and what the family does together. */
export function updateWeek(sim: Sim): void {
  const life = sim.life;
  if (!life) return;
  const date = sim.date;
  const minute = date.minuteOfDay;
  for (const c of sim.characters) {
    if (c.away) {
      if (sim.tick >= c.away.until) comeHome(sim, c);
      continue;
    }
    const shift = shiftToday(sim, c);
    if (!shift || c.outing) continue;
    const leave = Math.round(shift[0] * 60) - 30;
    // The alarm clock, an hour and a half before the day starts.
    if (minute === leave - 60 && c.pose.asleep && !c.sick && !c.task?.commanded) {
      endTask(sim, c, false);
      sim.record('alarm', c, `The alarm clock got ${c.name} up.`, {});
      if (c.quirks.includes('night-owl')) addMoodlet(sim, c, { id: 'alarm', label: 'hates the alarm clock', value: -4, hours: 2 });
    }
    if (minute !== leave) continue;
    const place = jobOf(sim, c)!.place;
    if (c.sick || c.meltdown) {
      sim.record('stayed-home', c, c.sick ? `${c.name} is ill and stays at home.` : `${c.name} is in no state to go to ${place}.`, {});
      continue;
    }
    if (c.pose.asleep && !c.task?.commanded) endTask(sim, c, false);
    else if (c.task && !c.task.commanded) endTask(sim, c, false);
    c.outing = { kind: jobOf(sim, c)!.kind, place, back: tickOfHour(sim, shift[1]) + 20 * MINUTE, leaveBy: sim.tick + 40 * MINUTE, retry: 0 };
  }
  updateRituals(sim);
  updateChores(sim);
  updateCurfew(sim);
  if (sim.tick % (5 * MINUTE) === 0) sendToBed(sim);
  if (sim.tick % HOUR === 0) {
    payDay(sim);
    weekdayMood(sim);
    if (date.hour === 6) for (const c of sim.characters) c.bedCalls = 0;
    // Half past seven would be better; the hour will do: what came home from school is looked at after dinner.
    if (date.hour === 20) readReports(sim);
    // Saturday morning is for the market; an empty fridge is for whoever is in.
    const open = date.hour >= 8 && date.hour < 19;
    if (date.weekdayIndex === 5 && date.hour === 10 && shoppingNeeded(sim, 0.9)) sendShopping(sim, true);
    else if (open && shoppingNeeded(sim, 0.15) && sim.tick - sim.family.shopTried >= 3 * HOUR && !sim.characters.some((c) => c.outing?.kind === 'shop' || c.away?.kind === 'shop')) {
      if (sendShopping(sim, false)) sim.family.shopTried = sim.tick;
    }
  }
}

/** For the status line: "at work until 16:30". */
export function awayText(c: Character): string | null {
  if (!c.away) return null;
  if (c.away.kind === 'out') return c.away.sneaked ? 'out without leave' : `out in ${c.away.place}${c.evening ? `, due home by ${clockOf(c.evening.curfew)}` : ''}`;
  const date = dateAtTick(c.away.until);
  const until = `${String(date.hour).padStart(2, '0')}:${String(date.minute).padStart(2, '0')}`;
  const where = c.away.kind === 'work' ? 'at work' : c.away.kind === 'school' ? 'at school' : 'out shopping';
  return `${where} until ${until}`;
}

export function outingText(c: Character): string | null {
  return c.outing ? `leaving for ${c.outing.place}` : null;
}
