/**
 * The map format and the shared world types.
 *
 * Coordinates: x grows east, y grows south, both in whole tiles.
 * Levels: -1 is the cellar, 0 the ground floor, 1 upstairs.
 */
export type Dir = 'N' | 'E' | 'S' | 'W';

export const DIR_VECTORS: Record<Dir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};

export const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };
export const ALL_DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'];

export interface TilePos {
  level: number;
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FloorType =
  | 'wood'
  | 'planks'
  | 'tile'
  | 'carpet'
  | 'stone'
  | 'concrete'
  | 'grass'
  | 'path';

/** Who may enter (section 6.3). */
export type AccessRule = 'public' | 'household' | 'private' | 'staff' | 'forbidden-to-some';

// ---------------------------------------------------------------------------
// Map file
// ---------------------------------------------------------------------------

/**
 * A room is a set of rectangles on one level. Walls are not listed in the map:
 * a wall stands on every tile edge where two different rooms meet, or where a
 * room meets nothing. Later rooms in the list overwrite earlier ones, so the
 * garden can be given as the whole lot and the house laid on top.
 */
export interface RoomData {
  id: string;
  name: string;
  level: number;
  floor: FloorType;
  /** Outdoor rooms have no walls between each other and a fence at the lot edge. */
  outdoor?: boolean;
  access?: AccessRule;
  /** A bathroom or toilet: one person at a time, behind a locked door (section 6.1). */
  bathroom?: boolean;
  /** The names of the people whose room this is. */
  owners?: string[];
  rects: Rect[];
  /** Areas with a different floor, such as a garden path. */
  patches?: { floor: FloorType; rects: Rect[] }[];
}

/** One edge of one tile. */
export interface EdgeRef {
  level: number;
  x: number;
  y: number;
  side: Dir;
}

export type DoorState = 'open' | 'closed' | 'locked';

export interface DoorData extends EdgeRef {
  id: string;
  name: string;
  state?: DoorState;
  /** The lock it has (section 6.2): whoever carries a key that opens this lock can pass it locked. */
  lock?: string;
}

/**
 * A straight staircase. (x, y) is the foot: the tile on the lower level where
 * a character steps on. The stairs then run `length` tiles in direction `dir`
 * and arrive on the tile after that, one level up.
 */
export interface StairData {
  id: string;
  lower: number;
  x: number;
  y: number;
  dir: Dir;
  length: number;
}

export interface ObjectData {
  type: string;
  level: number;
  /** North-west corner of the footprint. */
  x: number;
  y: number;
  /** The side the front faces. */
  facing: Dir;
}

export interface MapData {
  id: string;
  name: string;
  width: number;
  height: number;
  levels: { level: number; name: string }[];
  rooms: RoomData[];
  /** Doorless gaps in walls. */
  openings: EdgeRef[];
  doors: DoorData[];
  stairs: StairData[];
  objects: ObjectData[];
  /** Where the first character starts. */
  spawn: TilePos;
}

// ---------------------------------------------------------------------------
// Object types
// ---------------------------------------------------------------------------

export interface ObjectTypeDef {
  id: string;
  name: string;
  /** Footprint in tiles when facing north or south; swapped for east and west. */
  w: number;
  h: number;
  /** 'block': nobody can walk through it. 'free': it can be walked over (chairs, toys). */
  walk: 'block' | 'free';
  /** Where a character stands to use it: in front, on it, or anywhere beside it. */
  use: 'front' | 'on' | 'around';
  /** Hangs on the wall behind it (posters). */
  wallMounted?: boolean;
  /** Can break with use, and then needs a repair. */
  breakable?: boolean;
  /** It runs on electricity: no use in a power cut (section 12). */
  electric?: boolean;
  /** Breaks at a knock, and can be knocked over in passing: a vase. */
  fragile?: boolean;
  /** How many people can use it at once: two in a double bed, three on the sofa. Default 1. */
  capacity?: number;
  /** How many portions of food it holds when full (a fridge). */
  stock?: number;
  /** Small enough to be put out of sight by the Voice: a guitar, the toys (section 9.8). */
  small?: boolean;
  /** Things can be kept in it: a sideboard, a wardrobe, under the flowers (section 10.2). */
  holds?: boolean;
  /** It is kept locked, and this is its lock: the liquor cabinet (section 6.1). */
  lock?: string;
  /** Not for the children (section 6.3). */
  adultsOnly?: boolean;
}

// ---------------------------------------------------------------------------
// Built world
// ---------------------------------------------------------------------------

export interface Room {
  index: number;
  id: string;
  name: string;
  level: number;
  floor: FloorType;
  outdoor: boolean;
  access: AccessRule;
  bathroom: boolean;
  owners: string[];
  // --- State that changes during the game.
  /** Who has the bathroom, or is on the way to it. */
  user: number | null;
  /** Who is waiting outside for it, first come first served. */
  queue: number[];
}

export interface Door {
  index: number;
  id: string;
  name: string;
  level: number;
  x: number;
  y: number;
  side: Dir;
  state: DoorState;
  /** The character who locked it from inside (a bathroom in use), or null. */
  lockedBy: number | null;
  /** The lock it has, or null: a door with none can only be locked and unlocked by the Voice. */
  lock: string | null;
  /** The two tiles the door joins. */
  a: TilePos;
  b: TilePos;
}

export interface Stair {
  index: number;
  id: string;
  lower: number;
  upper: number;
  dir: Dir;
  length: number;
  /** On the lower level. */
  foot: TilePos;
  /** On the upper level. */
  head: TilePos;
  /** The tiles the staircase occupies (x, y only; blocked on both levels). */
  run: { x: number; y: number }[];
}

export interface WorldObject {
  index: number;
  type: ObjectTypeDef;
  level: number;
  x: number;
  y: number;
  /** Footprint after rotation. */
  w: number;
  h: number;
  facing: Dir;
  /** Where a character can stand to use it. */
  useTiles: TilePos[];
  // --- State that changes during the game (docs/design.md section 3).
  /** The characters using it or on their way to it. Never more than the type's capacity. */
  users: number[];
  /** 0 is spotless, 100 is filthy. */
  dirt: number;
  broken: boolean;
  /** Portions of food left in it (a fridge). */
  stock: number;
  /** Particular things kept in it, by name and number: slices of a cake someone baked. */
  items: Record<string, number>;
  /** Put out of sight by the Voice: nobody can use it, and whoever comes for it finds it gone (section 9.8). */
  hidden: boolean;
}

export type EdgeKind = 'open' | 'wall' | 'fence' | 'door';

export function sameTile(a: TilePos, b: TilePos): boolean {
  return a.level === b.level && a.x === b.x && a.y === b.y;
}
