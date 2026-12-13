import { describe, expect, it } from 'vitest';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { TICKS_PER_GAME_HOUR } from '../src/sim/core/calendar.ts';
import { tileOf } from '../src/sim/agent/character.ts';
import { findPath } from '../src/sim/path/astar.ts';

/** With every key in the pocket: the shed is kept locked (section 6.2). */
const KEYS = { canPassLocked: (): boolean => true };
import type { Sim } from '../src/sim/sim.ts';
import { sameTile } from '../src/sim/world/types.ts';
import { World } from '../src/sim/world/world.ts';
import { novakSim, novakWorld, room, testMap, TEST_TYPES } from './helpers.ts';

/** Runs until the character is idle again; fails if that takes over two game hours. */
function walkUntilDone(sim: Sim): number {
  const c = sim.characters[0]!;
  const start = sim.tick;
  sim.step();
  while (c.route.length > 0 || c.wait > 0) {
    sim.step();
    if (sim.tick - start > 2 * TICKS_PER_GAME_HOUR) throw new Error(`stuck: ${JSON.stringify(c)}`);
  }
  return sim.tick - start;
}

describe('the Novak house map', () => {
  const world = novakWorld();

  it('has three levels and every room of the design', () => {
    expect(world.levels).toEqual([-1, 0, 1]);
    const names = world.rooms.map((r) => r.name);
    for (const name of [
      'Kitchen',
      'Dining room',
      'Living room',
      'Bathroom',
      'Toilet',
      "Parents' bedroom",
      "Ema's room",
      "Tom's room",
      'Study',
      'Cellar',
      'Garden',
    ]) {
      expect(names).toContain(name);
    }
  });

  it('places every object type of the design at least once', () => {
    const placed = new Set(world.objects.map((o) => o.type.id));
    for (const type of OBJECT_TYPES) expect(placed, type.id).toContain(type.id);
  });

  it('puts walls between rooms, a fence round the garden and nothing inside a room', () => {
    // Kitchen (8, 3) | dining room (9, 3): a wall.
    expect(world.edge(0, 8, 3, 'E').kind).toBe('wall');
    // The same wall one tile south is the open archway.
    expect(world.edge(0, 8, 4, 'E').kind).toBe('open');
    // Inside the kitchen.
    expect(world.edge(0, 4, 4, 'E').kind).toBe('open');
    // House wall against the garden, and the lot edge.
    expect(world.edge(0, 3, 4, 'W').kind).toBe('wall');
    expect(world.edge(0, 0, 5, 'W').kind).toBe('fence');
    // The front door, seen from both sides.
    expect(world.edge(0, 8, 12, 'S').door?.id).toBe('front-door');
    expect(world.edge(0, 8, 13, 'N').door?.id).toBe('front-door');
  });

  it('starts with every door closed, and the shed locked', () => {
    expect(world.doors.length).toBe(11);
    expect(world.doors.every((d) => d.state === (d.id === 'shed-door' ? 'locked' : 'closed'))).toBe(true);
    expect(world.doors.filter((d) => d.lock === 'house').map((d) => d.id).sort()).toEqual(['back-door', 'front-door', 'garden-door']);
  });

  it('joins the three levels with stairs', () => {
    const up = world.stairs.find((s) => s.id === 'stairs-up')!;
    expect(up.foot).toEqual({ level: 0, x: 7, y: 12 });
    expect(up.head).toEqual({ level: 1, x: 7, y: 8 });
    const down = world.stairs.find((s) => s.id === 'stairs-cellar')!;
    expect(down.foot).toEqual({ level: -1, x: 9, y: 12 });
    expect(down.head).toEqual({ level: 0, x: 9, y: 8 });
    // The hall floor is open above the cellar stairs.
    expect(world.isHole(0, 9, 10)).toBe(true);
  });

  it('can be walked from the bed to every object on every floor', () => {
    const bed = world.objects.find((o) => o.type.id === 'double_bed')!;
    const from = bed.useTiles[0]!;
    for (const object of world.objects) {
      const path = findPath(world, from, object.useTiles, KEYS);
      expect(path, `${object.type.name} at level ${object.level} (${object.x}, ${object.y})`).not.toBeNull();
    }
  });

  it('has no walkable tile that is cut off from the rest', () => {
    const from = world.map.spawn;
    for (const level of world.levels) {
      for (let y = 0; y < world.height; y++) {
        for (let x = 0; x < world.width; x++) {
          if (!world.isWalkable(level, x, y)) continue;
          expect(findPath(world, from, [{ level, x, y }], KEYS), `level ${level} (${x}, ${y})`).not.toBeNull();
        }
      }
    }
  });
});

describe('map checks', () => {
  const base = { width: 4, height: 2, rooms: [room('a', 0, 0, 0, 2, 2), room('b', 0, 2, 0, 2, 2)] };

  it('rejects a door that is not on a wall', () => {
    const map = testMap({ ...base, doors: [{ id: 'd', name: 'Door', level: 0, x: 0, y: 0, side: 'E' }] });
    expect(() => new World(map, TEST_TYPES)).toThrow(/not on a wall/);
  });

  it('rejects overlapping objects and unknown types', () => {
    const overlap = testMap({
      ...base,
      objects: [
        { type: 'crate', level: 0, x: 0, y: 0, facing: 'S' },
        { type: 'shelf', level: 0, x: 0, y: 0, facing: 'S' },
      ],
    });
    expect(() => new World(overlap, TEST_TYPES)).toThrow(/overlaps/);
    const unknown = testMap({ ...base, objects: [{ type: 'unicorn', level: 0, x: 0, y: 0, facing: 'S' }] });
    expect(() => new World(unknown, TEST_TYPES)).toThrow(/unknown object type/);
  });

  it('rejects an object nobody can reach', () => {
    // Four crates in a 2 x 2 room leave no tile to stand on.
    const map = testMap({
      ...base,
      spawn: { level: 0, x: 3, y: 0 },
      objects: [
        { type: 'crate', level: 0, x: 0, y: 0, facing: 'S' },
        { type: 'crate', level: 0, x: 1, y: 0, facing: 'S' },
        { type: 'crate', level: 0, x: 0, y: 1, facing: 'S' },
        { type: 'crate', level: 0, x: 1, y: 1, facing: 'S' },
      ],
    });
    expect(() => new World(map, TEST_TYPES)).toThrow(/cannot be reached/);
  });

  it('rejects furniture standing in a doorway', () => {
    const map = testMap({
      ...base,
      spawn: { level: 0, x: 0, y: 0 },
      doors: [{ id: 'd', name: 'Door', level: 0, x: 1, y: 0, side: 'E' }],
      objects: [{ type: 'crate', level: 0, x: 2, y: 0, facing: 'S' }],
    });
    expect(() => new World(map, TEST_TYPES)).toThrow(/blocked/);
  });

  it('accepts the Novak house', () => {
    expect(() => new World(NOVAK_HOUSE, OBJECT_TYPES)).not.toThrow();
  });
});

describe('walking in the house', () => {
  it('walks from the bed to the fridge, down the stairs and through two doors', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const fridge = sim.world.objects.find((o) => o.type.id === 'fridge')!;
    expect(c.level).toBe(1);

    sim.enqueue({ type: 'walk-to-object', character: 0, object: fridge.index });
    walkUntilDone(sim);

    expect(c.activity).toBe('idle');
    expect(c.level).toBe(0);
    expect(c.height).toBe(0);
    expect(fridge.useTiles.some((t) => sameTile(t, tileOf(c)))).toBe(true);

    const opened = sim.events.filter((e) => e.kind === 'door-opened').map((e) => sim.world.doors[e.door!]!.id);
    expect(opened).toEqual(['parents-door', 'kitchen-door']);
    expect(sim.events.filter((e) => e.kind === 'door-closed').length).toBe(2);
    expect(sim.world.doors.every((d) => d.state === (d.lock === 'shed' ? 'locked' : 'closed'))).toBe(true);
    expect(sim.events[sim.events.length - 1]!.text).toBe('Viktor reached the fridge.');
  });

  it('never crosses a wall or a corner, and never stands on furniture, on the way', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const targets = ['washing_machine', 'rocket', 'bathtub', 'tv', 'toys'];
    for (const id of targets) {
      const object = sim.world.objects.find((o) => o.type.id === id)!;
      sim.enqueue({ type: 'walk-to-object', character: 0, object: object.index });
      sim.step();
      while (c.route.length > 0 || c.wait > 0) {
        const before = tileOf(c);
        const wasOnStairs = c.activity === 'on-stairs';
        sim.step();
        if (c.activity === 'on-stairs' || wasOnStairs) continue;
        const t = tileOf(c);
        const where = `${id}: level ${t.level} (${c.x}, ${c.y})`;
        expect(sim.world.isWalkable(t.level, t.x, t.y), where).toBe(true);
        // From tile to tile only through open edges and doors, never through a wall or across a corner.
        const dx = t.x - before.x;
        const dy = t.y - before.y;
        if (dx !== 0 && dy !== 0) expect(sim.world.diagonalOpen(before.level, before.x, before.y, dx, dy), where).toBe(true);
        else if (dx !== 0 || dy !== 0) {
          const side = dx > 0 ? 'E' : dx < 0 ? 'W' : dy > 0 ? 'S' : 'N';
          expect(['open', 'door'], where).toContain(sim.world.edge(before.level, before.x, before.y, side).kind);
        }
      }
      expect(object.useTiles.some((t) => sameTile(t, tileOf(c))), id).toBe(true);
    }
  });

  it('reaches every object in the house from wherever it stands', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    for (const object of sim.world.objects) {
      sim.enqueue({ type: 'walk-to-object', character: 0, object: object.index });
      walkUntilDone(sim);
      expect(object.useTiles.some((t) => sameTile(t, tileOf(c))), object.type.name).toBe(true);
    }
    expect(sim.countOf('no-route')).toBe(0);
  });

  it('takes longer on the stairs than on flat floor', () => {
    const sim = novakSim();
    // Foot of the stairs on the ground floor to the head upstairs: 4 tiles.
    const c = sim.characters[0]!;
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 0, x: 7, y: 12 } });
    walkUntilDone(sim);
    expect(tileOf(c)).toEqual({ level: 0, x: 7, y: 12 });
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 1, x: 7, y: 8 } });
    const stairTicks = walkUntilDone(sim);
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 1, x: 11, y: 8 } });
    const flatTicks = walkUntilDone(sim);
    expect(stairTicks).toBeGreaterThan(flatTicks * 1.5);
  });

  it('is halfway between floors halfway up the stairs', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 0, x: 7, y: 12 } });
    sim.step();
    let sawHalfway = false;
    while (c.route.length > 0 || c.wait > 0) {
      sim.step();
      if (c.activity === 'on-stairs' && c.height > 0.4 && c.height < 0.6) sawHalfway = true;
    }
    expect(sawHalfway).toBe(true);
    expect(c.height).toBe(0);
  });

  it('can be turned round halfway, even on the stairs', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 0, x: 8, y: 14 } });
    sim.step();
    while (c.activity !== 'on-stairs') sim.step();
    sim.run(10);
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: sim.world.map.spawn });
    walkUntilDone(sim);
    expect(tileOf(c)).toEqual(sim.world.map.spawn);
    expect(sim.world.doors.every((d) => d.state === (d.lock === 'shed' ? 'locked' : 'closed'))).toBe(true);
  });

  it('stays put and says so when there is no way', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const before = { x: c.x, y: c.y, level: c.level };
    // A tile outside every room on the upper floor.
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 1, x: 4, y: 11 } });
    sim.run(40);
    expect({ x: c.x, y: c.y, level: c.level }).toEqual(before);
    expect(sim.events[sim.events.length - 1]!.kind).toBe('no-route');
  });

  it('stops at a door that was locked after the route was planned', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const door = sim.world.doors.find((d) => d.id === 'parents-door')!;
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 1, x: 7, y: 8 } });
    sim.step();
    sim.enqueue({ type: 'set-door', door: door.index, state: 'locked' });
    sim.run(400);
    expect(c.activity).toBe('idle');
    expect(sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y))!.id).toBe('parents-bedroom');
    expect(sim.events[sim.events.length - 1]!.text).toBe("Viktor found the parents' bedroom door locked.");
  });

  it('gives the same game for the same seed and commands', () => {
    const play = (): string => {
      const sim = novakSim(7);
      const objects = sim.world.objects;
      for (let i = 0; i < 12; i++) {
        sim.enqueue({ type: 'walk-to-object', character: 0, object: sim.rng.pick(objects).index });
        sim.run(300);
      }
      return JSON.stringify(sim.snapshot());
    };
    expect(play()).toBe(play());
  });
});
