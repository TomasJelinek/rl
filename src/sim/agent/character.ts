import type { Belief } from '../mind/beliefs.ts';
import type { Recall } from '../mind/memory.ts';
import type { PathStep } from '../path/astar.ts';
import type { TilePos } from '../world/types.ts';
import type { PoseKind, Stage } from './actions.ts';
import { NEEDS, personalRate, type Need, type Needs } from './needs.ts';

/** Tiles per tick for an average walker. Three tiles per real second at 1x (docs/design.md section 17). */
export const WALK_SPEED = 0.15;
/** Stairs are slower than flat floor (section 6.4). */
export const STAIR_SPEED = 0.075;
/** How long it takes to open a closed door, in ticks. */
export const DOOR_OPEN_TICKS = 8;

export type Activity = 'idle' | 'walking' | 'opening-door' | 'on-stairs';

export type HairStyle = 'short' | 'long' | 'bob' | 'spiky';
/** The one thing each of them is never seen without (section 4.11). */
export type SignatureItem = 'overalls' | 'running-shoes' | 'headphones' | 'cape';
export type Gait = 'heavy' | 'brisk' | 'slouch' | 'bouncy';

/** Colours and size of the model. Plain data; the renderer reads it. */
export interface Look {
  shirt: number;
  trousers: number;
  skin: number;
  hair: number;
  /** 1 is an average adult. */
  height: number;
  /** 1 is an average build; more is broader. */
  build?: number;
  hairStyle?: HairStyle;
  item?: SignatureItem;
  gait?: Gait;
}

/** 1–10, changing slowly (section 4.1). */
export interface Attributes {
  strength: number;
  agility: number;
  endurance: number;
  intelligence: number;
  charisma: number;
  willpower: number;
  creativity: number;
  perception: number;
}

/** 0–100 sliders, fixed for life (section 4.2). */
export interface Personality {
  extraversion: number;
  neatness: number;
  activity: number;
  playfulness: number;
  kindness: number;
  calm: number;
  curiosity: number;
}

export type Quirk = 'night-owl' | 'glutton' | 'prankster' | 'abrasive' | 'grudge-holder' | 'daredevil' | 'snorer';

export type Role = 'spouse' | 'parent' | 'child' | 'sibling';

/** How one character stands with another (section 4.8). */
export interface Relation {
  /** What the other is to them: Tom's relation to Hana has the role 'parent'. */
  role: Role;
  /** -100 .. 100 */
  affinity: number;
  /** 0 .. 100 */
  trust: number;
}

export type SicknessKind = 'stomach' | 'runs' | 'bug' | 'cold' | 'hangover';
export interface Sickness {
  kind: SicknessKind;
  until: number;
  /** The tick of the next bout (retching, a sneeze). */
  nextBout: number;
}

/** How a meltdown plays out (section 4.7). */
export type MeltdownStyle = 'rage' | 'hide' | 'chaos' | 'cry';
export interface Meltdown {
  until: number;
  style: MeltdownStyle;
  /** How many things have been kicked or messed up so far. */
  acts: number;
}

/** Something a character dreads (docs/design.md section 4.6). Every condition given must hold. */
export interface FearDef {
  id: string;
  /** After "afraid of": "the cellar at night". */
  label: string;
  /** Being in this room. */
  room?: string;
  /** Only after dark. */
  night?: boolean;
  /** Only while the room is filthy. */
  filthy?: boolean;
  /** Doing this action. */
  action?: string;
  /** Only with someone else in the room. */
  watched?: boolean;
}
export interface Fear extends FearDef {
  /** How often it has been faced. Often enough, and it fades. */
  faced: number;
}

/** Something a hobby can make a character want (section 4.6). */
export interface WishDef {
  hobby: string;
  /** After "wants to": "beat the final boss". */
  label: string;
  /** Hours at the hobby until it comes true. */
  hours: number;
  /** A wish for life: it never lapses. */
  lasting?: boolean;
}

/** A want the character holds right now. Up to three at a time. */
export interface Desire {
  kind: 'hobby' | 'even' | 'make-up';
  label: string;
  hobby?: string;
  /** Who it is about. */
  person?: number;
  /** How much it takes, and how much is done. */
  need: number;
  done: number;
  /** The tick at which it lapses, or null for a lasting one. */
  until: number | null;
}

/** A person as written in a family file. */
export interface PersonDef {
  name: string;
  surname: string;
  age: number;
  job: string;
  /** The type of bed they call their own. */
  bedType: string;
  stage: Stage;
  /** Their signature colour: the Inspector, their name, their bubble (section 4.11). */
  color: number;
  look: Look;
  attributes: Attributes;
  personality: Personality;
  quirks: Quirk[];
  /** How much they enjoy each hobby, 0–100 (section 4.4). Anything not listed leaves them cold. */
  hobbies: Record<string, number>;
  /** Foods they love and cannot stand. */
  likes: string[];
  hates: string[];
  /** 0–10 (section 4.5). */
  skills: { cooking: number; handiness: number };
  /** What the others are to them, by name: for Tom, `{ Hana: 'parent' }`. */
  family?: Record<string, Role>;
  fears?: FearDef[];
  /** What their hobbies can set them wanting. */
  wishes?: WishDef[];
  /** Needs at the start of the game. */
  needs: Needs;
}

/** A passing reason to feel better or worse (docs/design.md section 4.7). */
export interface Moodlet {
  id: string;
  label: string;
  value: number;
  /** The tick at which it wears off. */
  until: number;
}

/** What a character is busy with: on the way to an object or a person, waiting for a bathroom, or at it. */
export interface Task {
  /** The object, or null for something done on the spot (collapsing) or to a person. */
  object: number | null;
  /** The person it is done to (a hug, a row), or null. */
  person: number | null;
  action: string;
  /** The seat used while doing it, if any. */
  seat: number | null;
  /** Which place on the object or seat they take: the left or right side of the bed. */
  slot: number;
  phase: 'going' | 'waiting' | 'doing';
  /** Waiting outside a bathroom: when patience runs out. */
  waitUntil: number;
  /** On the way to walk in on someone, not knowing it. */
  barging: boolean;
  /** Doing it the way they only do when nobody is watching (section 3). */
  alone: boolean;
  /** How many times the walk was started again (the other person moved). */
  tries: number;
  ticksLeft: number;
  totalTicks: number;
  /** Ordered by the player. Orders are not dropped for a critical need. */
  commanded: boolean;
  /** The order led into a fear and has already cost double for it (section 4.6). */
  dreaded?: boolean;
  /** Repeating the same fun gives less each time (section 5, variety). */
  funFactor: number;
  /** Washing in a dirty shower helps less. */
  hygieneFactor: number;
  /** For the Inspector: "hungry", "bedtime", "the Voice said so". */
  why: string;
}

/** One of the options a character weighed (shown in the Inspector). */
export interface Option {
  object: number | null;
  /** The person it would be done to, or null. */
  person: number | null;
  action: string;
  label: string;
  score: number;
  why: string;
  /** Game minutes until it is done, walking included. */
  minutes: number;
}

export interface Pose {
  kind: PoseKind;
  /** The object the character is on, or null when standing on the floor. */
  on: number | null;
  asleep: boolean;
}

/**
 * A character's state. Plain data, so it can be saved as JSON.
 * Positions are in tiles; the centre of tile (3, 4) is x 3.5, y 4.5.
 */
export interface Character {
  id: number;
  name: string;
  surname: string;
  age: number;
  job: string;
  stage: Stage;
  color: number;
  look: Look;
  attributes: Attributes;
  personality: Personality;
  quirks: Quirk[];
  hobbies: Record<string, number>;
  likes: string[];
  hates: string[];
  skills: { cooking: number; handiness: number };

  // --- Where they are
  x: number;
  y: number;
  /** The level the character counts as being on. */
  level: number;
  /** The exact height in levels: 0.5 is halfway up the stairs from the ground floor. */
  height: number;
  /** Direction of travel in radians: 0 faces south, a quarter turn faces east. */
  heading: number;
  activity: Activity;
  /** The tiles still to walk to, in order. */
  route: PathStep[];
  /** Where the route ends, and the object being walked to, if any. */
  goal: TilePos | null;
  goalObject: number | null;
  /** Ticks left before the next move (opening a door). */
  wait: number;
  /** A door this character opened and will close behind them. */
  openedDoor: number | null;
  /** A multiple of their usual walking speed: more than 1 while out for a run. */
  hurry: number;
  /** Total distance walked, in tiles. Drives the walk animation. */
  distanceWalked: number;
  /** Where the character was one tick ago, for smooth drawing. */
  prevX: number;
  prevY: number;
  prevHeight: number;

  // --- How they are
  needs: Needs;
  /** How fast each need runs down for this person, as a multiple of the usual rate. */
  rates: Needs;
  /** -100 .. +100: the needs on average, plus moodlets, less Stress and Shame. */
  mood: number;
  moodlets: Moodlet[];
  /** Needs that have turned critical and are not yet dealt with. */
  alarms: Record<Need, boolean>;
  /** 0–100: the pressure meter. At 100 they melt down (section 4.7). */
  stress: number;
  /** 0–100: fades in hours. The ashamed keep away from people. */
  shame: number;
  meltdown: Meltdown | null;
  sick: Sickness | null;
  /** Drinks this evening, for the morning after. */
  drinks: number;
  /** What they last ate, and when. */
  lastFood: { food: string; tick: number } | null;
  /** How they stand with each of the others, by character id. */
  relations: Record<number, Relation>;
  /** A passing reaction shown over their head: a hug received, a sneeze. */
  react: { icon: string; until: number } | null;

  // --- What they know, remember, want and dread (sections 4.6, 4.10 and 7)
  /** The private facts they hold to be true. They can be stale, and wrong. */
  beliefs: Belief[];
  recall: Recall;
  /** When they last saw each of the others, by character id. */
  lastSeen: Record<number, number>;
  fears: Fear[];
  wishes: WishDef[];
  desires: Desire[];

  // --- What they are doing
  task: Task | null;
  pose: Pose;
  /** Standing about until this tick. */
  idleUntil: number;
  /** After walking somewhere for its own sake: how long to stand there, in ticks. */
  linger: number;
  /** Strolling about with nothing to do. Dropped at once when a need turns critical. */
  wandering: boolean;
  /** The last options weighed, best first. */
  options: Option[];
  /** How often each action was done lately; fades with time. */
  recent: Record<string, number>;
  /** Objects that could not be reached, and until which tick to leave them alone. */
  avoid: Record<number, number>;
  /** Their own bed (an object index), or null. */
  bed: number | null;
}

export function createCharacter(id: number, def: PersonDef, at: TilePos, bed: number | null): Character {
  return {
    id,
    name: def.name,
    surname: def.surname,
    age: def.age,
    job: def.job,
    stage: def.stage,
    color: def.color,
    look: { ...def.look },
    attributes: { ...def.attributes },
    personality: { ...def.personality },
    quirks: [...def.quirks],
    hobbies: { ...def.hobbies },
    likes: [...def.likes],
    hates: [...def.hates],
    skills: { ...def.skills },
    x: at.x + 0.5,
    y: at.y + 0.5,
    level: at.level,
    height: at.level,
    heading: 0,
    activity: 'idle',
    route: [],
    goal: null,
    goalObject: null,
    wait: 0,
    openedDoor: null,
    hurry: 1,
    distanceWalked: 0,
    prevX: at.x + 0.5,
    prevY: at.y + 0.5,
    prevHeight: at.level,
    needs: { ...def.needs },
    rates: Object.fromEntries(NEEDS.map((need) => [need, personalRate(need, def)])) as Needs,
    mood: 0,
    moodlets: [],
    alarms: {
      hunger: false,
      thirst: false,
      bladder: false,
      bowel: false,
      energy: false,
      hygiene: false,
      fun: false,
      social: false,
    },
    stress: 0,
    shame: 0,
    meltdown: null,
    sick: null,
    drinks: 0,
    lastFood: null,
    relations: {},
    react: null,
    beliefs: [],
    recall: { memories: [], routine: {} },
    lastSeen: {},
    fears: (def.fears ?? []).map((fear) => ({ ...fear, faced: 0 })),
    wishes: (def.wishes ?? []).map((wish) => ({ ...wish })),
    desires: [],
    task: null,
    pose: { kind: 'stand', on: null, asleep: false },
    idleUntil: 0,
    linger: 0,
    wandering: false,
    options: [],
    recent: {},
    avoid: {},
    bed,
  };
}

/** The tile the character stands on. */
export function tileOf(c: Character): TilePos {
  return { level: c.level, x: Math.floor(c.x), y: Math.floor(c.y) };
}

/** How fast they walk: the agile are quicker, the worn out drag their feet (section 4.3). */
export function walkSpeed(c: Character): number {
  let factor = 1 + (c.attributes.agility - 4) * 0.03;
  if (c.stage === 'child') factor *= 0.94;
  const energy = energyState(c);
  if (energy === 'hyper') factor *= 1.2;
  else if (energy === 'sleepy') factor *= 0.85;
  else if (energy === 'exhausted') factor *= 0.65;
  return factor * c.hurry;
}

export type EnergyState = 'hyper' | 'normal' | 'sleepy' | 'exhausted';

/** The extremes of Energy (section 4.3): bouncing off the walls, yawning, or barely upright. */
export function energyState(c: Character): EnergyState {
  if (c.needs.energy < 10) return 'exhausted';
  if (c.needs.energy < 22) return 'sleepy';
  if (c.needs.energy > 88 && c.personality.activity >= 70 && c.needs.fun < 70) return 'hyper';
  return 'normal';
}

export function hasQuirk(c: Character, quirk: Quirk): boolean {
  return c.quirks.includes(quirk);
}

/** When they go to bed and get up, in hours of the day. Children early, night owls late. */
export function bedHours(c: Character): [number, number] {
  let bed = c.stage === 'child' ? 20.5 : 22;
  let up = c.stage === 'child' ? 6.5 : 6;
  if (hasQuirk(c, 'night-owl')) {
    bed += 1.5;
    up += 1;
  }
  return [bed, up];
}
