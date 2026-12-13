import { ADVERTS } from '../src/data/actions.ts';
import { NOVAK_THINGS } from '../src/data/belongings.ts';
import { NOVAKS } from '../src/data/families.ts';
import { NOVAK_LIFE } from '../src/data/life.ts';
import { EN } from '../src/data/lang/en.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { Sim } from '../src/sim/sim.ts';
import type { DoorData, MapData, ObjectData, ObjectTypeDef, RoomData, StairData } from '../src/sim/world/types.ts';
import { World } from '../src/sim/world/world.ts';

/** The Novak house with Viktor doing only what he is told: for walking tests. */
export function novakSim(seed = 1): Sim {
  return new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: [NOVAKS[0]!], seed, autonomy: false, language: EN, belongings: NOVAK_THINGS });
}

/** The Novak house with Viktor living by himself. */
export function livingSim(seed = 1): Sim {
  return new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: [NOVAKS[0]!], seed, language: EN, belongings: NOVAK_THINGS });
}

/** The whole family at home. */
export function familySim(seed = 1, autonomy = true): Sim {
  return new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed, autonomy, language: EN, belongings: NOVAK_THINGS });
}

/** The whole family with the whole week: work and school, money, rituals, dreams and the Director (step 9). */
export function fullSim(seed = 1, autonomy = true): Sim {
  return new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed, autonomy, language: EN, belongings: NOVAK_THINGS, life: NOVAK_LIFE });
}

export function novakWorld(): World {
  return new World(NOVAK_HOUSE, OBJECT_TYPES);
}

export const TEST_TYPES: readonly ObjectTypeDef[] = [
  { id: 'crate', name: 'Crate', w: 1, h: 1, walk: 'block', use: 'around' },
  { id: 'rug', name: 'Rug', w: 1, h: 1, walk: 'free', use: 'on' },
  { id: 'shelf', name: 'Shelf', w: 2, h: 1, walk: 'block', use: 'front' },
];

/** A small test map. Anything not given is empty. */
export function testMap(parts: {
  width: number;
  height: number;
  levels?: number[];
  rooms: RoomData[];
  doors?: DoorData[];
  stairs?: StairData[];
  objects?: ObjectData[];
  openings?: MapData['openings'];
  spawn?: MapData['spawn'];
}): MapData {
  const levels = parts.levels ?? [0];
  return {
    id: 'test',
    name: 'Test map',
    width: parts.width,
    height: parts.height,
    levels: levels.map((level) => ({ level, name: `Level ${level}` })),
    rooms: parts.rooms,
    openings: parts.openings ?? [],
    doors: parts.doors ?? [],
    stairs: parts.stairs ?? [],
    objects: parts.objects ?? [],
    spawn: parts.spawn ?? { level: levels[0]!, x: parts.rooms[0]!.rects[0]!.x, y: parts.rooms[0]!.rects[0]!.y },
  };
}

export function room(id: string, level: number, x: number, y: number, w: number, h: number): RoomData {
  return { id, name: id, level, floor: 'wood', rects: [{ x, y, w, h }] };
}

export function testWorld(parts: Parameters<typeof testMap>[0]): World {
  return new World(testMap(parts), TEST_TYPES);
}
