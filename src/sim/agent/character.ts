import type { PathStep } from '../path/astar.ts';
import type { TilePos } from '../world/types.ts';
import type { PoseKind } from './actions.ts';
import type { Need, Needs } from './needs.ts';

/** Tiles per tick. Three tiles per real second at 1x (docs/design.md section 17). */
export const WALK_SPEED = 0.15;
/** Stairs are slower than flat floor (section 6.4). */
export const STAIR_SPEED = 0.075;
/** How long it takes to open a closed door, in ticks. */
export const DOOR_OPEN_TICKS = 8;

export type Activity = 'idle' | 'walking' | 'opening-door' | 'on-stairs';

/** Colours and size of the model. Plain data; the renderer reads it. */
export interface Look {
  shirt: number;
  trousers: number;
  skin: number;
  hair: number;
  /** 1 is an average adult. */
  height: number;
}

/** A person as written in a family file. */
export interface PersonDef {
  name: string;
  surname: string;
  age: number;
  job: string;
  /** The type of bed they call their own. */
  bedType: string;
  look: Look;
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

/** What a character is busy with: on the way to an object, or using it. */
export interface Task {
  /** The object, or null for something done on the spot (collapsing). */
  object: number | null;
  action: string;
  /** The seat used while doing it, if any. */
  seat: number | null;
  phase: 'going' | 'doing';
  ticksLeft: number;
  totalTicks: number;
  /** Ordered by the player. Orders are not dropped for a critical need. */
  commanded: boolean;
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
  look: Look;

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
  /** Total distance walked, in tiles. Drives the walk animation. */
  distanceWalked: number;
  /** Where the character was one tick ago, for smooth drawing. */
  prevX: number;
  prevY: number;
  prevHeight: number;

  // --- How they are
  needs: Needs;
  /** -100 .. +100: the needs on average, plus moodlets. */
  mood: number;
  moodlets: Moodlet[];
  /** Needs that have turned critical and are not yet dealt with. */
  alarms: Record<Need, boolean>;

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
    look: { ...def.look },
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
    distanceWalked: 0,
    prevX: at.x + 0.5,
    prevY: at.y + 0.5,
    prevHeight: at.level,
    needs: { ...def.needs },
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
