import { describe, expect, it } from 'vitest';
import { findPath, planRoute, straighten } from '../src/sim/path/astar.ts';
import { room, testWorld } from './helpers.ts';

const at = (x: number, y: number, level = 0) => ({ level, x, y });

describe('pathfinding: walls and blocked routes', () => {
  it('finds a straight route across an empty room', () => {
    const world = testWorld({ width: 6, height: 3, rooms: [room('a', 0, 0, 0, 6, 3)] });
    const path = findPath(world, at(0, 1), [at(5, 1)]);
    expect(path).not.toBeNull();
    expect(path!.length).toBe(6);
    expect(path![0]).toMatchObject({ x: 0, y: 1, via: 'start' });
    expect(path![5]).toMatchObject({ x: 5, y: 1, via: 'walk' });
  });

  it('returns null when a wall with no door is in the way', () => {
    const world = testWorld({
      width: 6,
      height: 3,
      rooms: [room('a', 0, 0, 0, 3, 3), room('b', 0, 3, 0, 3, 3)],
    });
    expect(findPath(world, at(0, 1), [at(5, 1)])).toBeNull();
  });

  it('returns null when the goal is outside every room or on furniture', () => {
    const world = testWorld({
      width: 6,
      height: 3,
      rooms: [room('a', 0, 0, 0, 3, 3)],
      objects: [{ type: 'crate', level: 0, x: 2, y: 2, facing: 'S' }],
    });
    expect(findPath(world, at(0, 0), [at(5, 1)])).toBeNull();
    expect(findPath(world, at(0, 0), [at(2, 2)])).toBeNull();
  });

  it('walks around furniture', () => {
    const world = testWorld({
      width: 5,
      height: 3,
      rooms: [room('a', 0, 0, 0, 5, 3)],
      objects: [
        { type: 'crate', level: 0, x: 2, y: 0, facing: 'S' },
        { type: 'crate', level: 0, x: 2, y: 1, facing: 'S' },
      ],
    });
    const path = findPath(world, at(0, 0), [at(4, 0)])!;
    expect(path.some((s) => s.x === 2 && s.y === 2)).toBe(true);
    expect(path.every((s) => !(s.x === 2 && s.y < 2))).toBe(true);
  });

  it('never cuts a corner', () => {
    // A crate at (1, 0): going from (0, 0) to (1, 1) diagonally would clip it.
    const world = testWorld({
      width: 3,
      height: 3,
      rooms: [room('a', 0, 0, 0, 3, 3)],
      objects: [{ type: 'crate', level: 0, x: 1, y: 0, facing: 'S' }],
    });
    const path = findPath(world, at(0, 0), [at(1, 1)])!;
    expect(path.map((s) => [s.x, s.y])).toEqual([
      [0, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(world.diagonalOpen(0, 0, 0, 1, 1)).toBe(false);
    expect(world.diagonalOpen(0, 0, 1, 1, 1)).toBe(true);
  });

  it('does not cut the corner of a wall either', () => {
    // Two rooms joined by a gap; the walker must go through the gap squarely.
    const world = testWorld({
      width: 4,
      height: 2,
      rooms: [room('a', 0, 0, 0, 2, 2), room('b', 0, 2, 0, 2, 2)],
      openings: [{ level: 0, x: 1, y: 0, side: 'E' }],
    });
    const path = findPath(world, at(1, 1), [at(2, 1)])!;
    expect(path.map((s) => [s.x, s.y])).toEqual([
      [1, 1],
      [1, 0],
      [2, 0],
      [2, 1],
    ]);
  });

  it('prefers not to walk over chairs and toys, but can', () => {
    const world = testWorld({
      width: 3,
      height: 2,
      rooms: [room('a', 0, 0, 0, 3, 2)],
      objects: [{ type: 'rug', level: 0, x: 1, y: 0, facing: 'S' }],
    });
    const around = findPath(world, at(0, 0), [at(2, 0)])!;
    expect(around.some((s) => s.x === 1 && s.y === 0)).toBe(false);
    const onto = findPath(world, at(0, 0), [at(1, 0)])!;
    expect(onto[onto.length - 1]).toMatchObject({ x: 1, y: 0 });
    // Straightening the route must not put the rug back under their feet.
    expect(world.lineOfSight(0, 0, 0, 2, 0)).toBe(false);
    expect(world.lineOfSight(0, 0, 0, 1, 0)).toBe(true);
    const walked = planRoute(world, at(0, 0), [at(2, 0)])!;
    expect(walked.map((s) => [s.x, s.y])).toEqual([
      [0, 0],
      [1, 1],
      [2, 0],
    ]);
  });

  it('goes to the nearest of several goals', () => {
    const world = testWorld({ width: 9, height: 1, rooms: [room('a', 0, 0, 0, 9, 1)] });
    const path = findPath(world, at(3, 0), [at(8, 0), at(1, 0)])!;
    expect(path[path.length - 1]).toMatchObject({ x: 1, y: 0 });
  });
});

describe('pathfinding: doors', () => {
  const twoRooms = (state: 'open' | 'closed' | 'locked') =>
    testWorld({
      width: 6,
      height: 3,
      rooms: [room('a', 0, 0, 0, 3, 3), room('b', 0, 3, 0, 3, 3)],
      doors: [{ id: 'd', name: 'Door', level: 0, x: 2, y: 1, side: 'E', state }],
    });

  it('goes through a closed door and marks the step', () => {
    const world = twoRooms('closed');
    const path = findPath(world, at(0, 0), [at(5, 2)])!;
    const through = path.find((s) => s.via === 'door')!;
    expect(through).toMatchObject({ x: 3, y: 1, door: 0 });
    const before = path[path.indexOf(through) - 1]!;
    expect(before).toMatchObject({ x: 2, y: 1 });
  });

  it('treats a locked door as a wall without the key', () => {
    const world = twoRooms('locked');
    expect(findPath(world, at(0, 0), [at(5, 2)])).toBeNull();
  });

  it('lets a key holder through a locked door', () => {
    const world = twoRooms('locked');
    const path = findPath(world, at(0, 0), [at(5, 2)], { canPassLocked: (door) => door.id === 'd' });
    expect(path).not.toBeNull();
    expect(path!.some((s) => s.via === 'door')).toBe(true);
  });

  it('takes a longer way round when a closed door saves too little', () => {
    // Two ways from left to right: a door straight ahead, or an open gap one tile further.
    const world = testWorld({
      width: 4,
      height: 2,
      rooms: [room('a', 0, 0, 0, 2, 2), room('b', 0, 2, 0, 2, 2)],
      doors: [{ id: 'd', name: 'Door', level: 0, x: 1, y: 0, side: 'E', state: 'closed' }],
      openings: [{ level: 0, x: 1, y: 1, side: 'E' }],
    });
    const path = findPath(world, at(0, 0), [at(3, 0)])!;
    expect(path.some((s) => s.via === 'door')).toBe(false);
    world.doors[0]!.state = 'open';
    const direct = findPath(world, at(0, 0), [at(3, 0)])!;
    expect(direct.length).toBe(4);
    expect(direct[2]!.via).toBe('door');
  });

  it('never crosses a door diagonally', () => {
    const world = twoRooms('open');
    const path = findPath(world, at(2, 0), [at(3, 2)])!;
    const i = path.findIndex((s) => s.via === 'door');
    expect(path[i - 1]).toMatchObject({ x: 2, y: 1 });
    expect(path[i]).toMatchObject({ x: 3, y: 1 });
  });
});

describe('pathfinding: stairs', () => {
  // Level 0 is a 3 x 6 room; stairs run north from (1, 4) for 3 tiles and
  // arrive at (1, 0) on level 1, which is a 3 x 1 landing.
  const twoFloors = () =>
    testWorld({
      width: 3,
      height: 6,
      levels: [0, 1],
      rooms: [room('down', 0, 0, 0, 3, 6), room('up', 1, 0, 0, 3, 1)],
      stairs: [{ id: 's', lower: 0, x: 1, y: 4, dir: 'N', length: 3 }],
    });

  it('climbs to the next level', () => {
    const world = twoFloors();
    const path = findPath(world, at(0, 5, 0), [at(2, 0, 1)])!;
    expect(path).not.toBeNull();
    const climb = path.find((s) => s.via === 'stairs')!;
    expect(climb).toMatchObject({ level: 1, x: 1, y: 0, stair: 0 });
    expect(path[path.indexOf(climb) - 1]).toMatchObject({ level: 0, x: 1, y: 4 });
    expect(path[path.length - 1]).toMatchObject({ level: 1, x: 2, y: 0 });
  });

  it('comes back down', () => {
    const world = twoFloors();
    const path = findPath(world, at(2, 0, 1), [at(0, 5, 0)])!;
    const descent = path.find((s) => s.via === 'stairs')!;
    expect(descent).toMatchObject({ level: 0, x: 1, y: 4 });
  });

  it('cannot walk onto the staircase from the side', () => {
    const world = twoFloors();
    expect(world.isWalkable(0, 1, 2)).toBe(false);
    expect(findPath(world, at(0, 2, 0), [at(1, 2, 0)])).toBeNull();
    // The staircase splits nothing here: the room is still joined around it.
    expect(findPath(world, at(0, 0, 0), [at(2, 0, 0)])).not.toBeNull();
  });

  it('leaves a hole upstairs where the stairs come up', () => {
    const world = testWorld({
      width: 3,
      height: 6,
      levels: [0, 1],
      rooms: [room('down', 0, 0, 0, 3, 6), room('up', 1, 0, 0, 3, 6)],
      stairs: [{ id: 's', lower: 0, x: 1, y: 4, dir: 'N', length: 3 }],
    });
    expect(world.isHole(1, 1, 2)).toBe(true);
    expect(world.isWalkable(1, 1, 2)).toBe(false);
    expect(world.isHole(0, 1, 2)).toBe(false);
  });

  it('returns null when levels are not joined', () => {
    const world = testWorld({
      width: 3,
      height: 3,
      levels: [0, 1],
      rooms: [room('down', 0, 0, 0, 3, 3), room('up', 1, 0, 0, 3, 3)],
    });
    expect(findPath(world, at(0, 0, 0), [at(0, 0, 1)])).toBeNull();
  });

  it('counts stairs as slower than flat floor', () => {
    // Two ways up: stairs right here, or... there is only one, so check the
    // cost through the link itself.
    const world = twoFloors();
    const link = world.stairLinksFrom(at(1, 4, 0))[0]!;
    expect(link.cost).toBeGreaterThan(link.stair.length + 1);
  });
});

describe('path straightening', () => {
  it('cuts straight across open floor', () => {
    const world = testWorld({ width: 8, height: 5, rooms: [room('a', 0, 0, 0, 8, 5)] });
    const path = findPath(world, at(0, 0), [at(7, 3)])!;
    expect(path.length).toBeGreaterThan(2);
    const route = straighten(world, path);
    expect(route.map((s) => [s.x, s.y])).toEqual([
      [0, 0],
      [7, 3],
    ]);
  });

  it('keeps the tiles on both sides of a door', () => {
    const world = testWorld({
      width: 8,
      height: 3,
      rooms: [room('a', 0, 0, 0, 4, 3), room('b', 0, 4, 0, 4, 3)],
      doors: [{ id: 'd', name: 'Door', level: 0, x: 3, y: 1, side: 'E' }],
    });
    const route = planRoute(world, at(0, 0), [at(7, 2)])!;
    expect(route.map((s) => [s.x, s.y, s.via])).toEqual([
      [0, 0, 'start'],
      [3, 1, 'walk'],
      [4, 1, 'door'],
      [7, 2, 'walk'],
    ]);
  });

  it('does not straighten through furniture', () => {
    const world = testWorld({
      width: 5,
      height: 3,
      rooms: [room('a', 0, 0, 0, 5, 3)],
      objects: [
        { type: 'crate', level: 0, x: 2, y: 0, facing: 'S' },
        { type: 'crate', level: 0, x: 2, y: 1, facing: 'S' },
      ],
    });
    const route = planRoute(world, at(0, 0), [at(4, 0)])!;
    expect(route.length).toBeGreaterThan(2);
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]!;
      const b = route[i]!;
      expect(world.lineOfSight(0, a.x, a.y, b.x, b.y)).toBe(true);
    }
    expect(world.lineOfSight(0, 0, 0, 4, 0)).toBe(false);
  });

  it('keeps both ends of the stairs', () => {
    const world = testWorld({
      width: 3,
      height: 6,
      levels: [0, 1],
      rooms: [room('down', 0, 0, 0, 3, 6), room('up', 1, 0, 0, 3, 1)],
      stairs: [{ id: 's', lower: 0, x: 1, y: 4, dir: 'N', length: 3 }],
    });
    const route = planRoute(world, at(0, 0, 0), [at(2, 0, 1)])!;
    const i = route.findIndex((s) => s.via === 'stairs');
    expect(route[i - 1]).toMatchObject({ level: 0, x: 1, y: 4 });
    expect(route[i]).toMatchObject({ level: 1, x: 1, y: 0 });
  });
});
