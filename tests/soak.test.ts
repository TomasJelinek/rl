import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR } from '../src/sim/core/calendar.ts';
import { novakSim } from './helpers.ts';

/** 30x speed is 600 ticks per real second (docs/implementation.md, performance budget). */
const TICK_BUDGET_PER_SECOND = 600;

describe('soak test', () => {
  it('walks to random objects for a whole game day without getting stuck', () => {
    const sim = novakSim(2026);
    const c = sim.characters[0]!;
    const objects = sim.world.objects;
    let idleSince = 0;
    let trips = 0;
    let lastMoved = 0;
    let lastX = c.x;
    let lastY = c.y;

    const started = performance.now();
    for (let tick = 0; tick < TICKS_PER_DAY; tick++) {
      if (c.route.length === 0 && c.wait === 0) {
        // Stand at each object for five game minutes, then pick the next one.
        if (tick - idleSince >= 100) {
          sim.enqueue({ type: 'walk-to-object', character: 0, object: sim.rng.pick(objects).index });
          trips++;
          // Count the trip once, also when the object picked is the one in front of him.
          idleSince = tick;
        }
      } else {
        idleSince = tick;
      }
      sim.step();
      // With nowhere to go (asleep on the floor, beside himself) he is not stuck.
      if (c.route.length === 0 || c.x !== lastX || c.y !== lastY) {
        lastMoved = tick;
        lastX = c.x;
        lastY = c.y;
      }
      // Stuck means: has somewhere to go but has not moved for two game hours.
      if (c.route.length > 0 && tick - lastMoved > 2 * TICKS_PER_GAME_HOUR) {
        throw new Error(`stuck at tick ${tick}: ${JSON.stringify(c)}`);
      }
    }
    const seconds = (performance.now() - started) / 1000;

    expect(trips).toBeGreaterThan(50);
    expect(sim.countOf('no-route')).toBe(0);
    expect(TICKS_PER_DAY / seconds).toBeGreaterThan(TICK_BUDGET_PER_SECOND);
  });
});

describe('engineering rules', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
    });

  it('keeps the simulation free of graphics, the page and real time', () => {
    const forbidden = [
      /from\s+['"][^'"]*\/(render|ui|audio)\//,
      /from\s+['"]three['"]/,
      /\bMath\.random\b/,
      /\bDate\.now\b/,
      /\bperformance\.now\b/,
      /\bnew Date\b/,
      /\b(document|window|requestAnimationFrame|setTimeout|setInterval)\b/,
    ];
    // The simulation knows nothing of the data it is given.
    for (const file of files('src/sim')) {
      const text = readFileSync(file, 'utf8');
      expect(/from\s+['"][^'"]*\/data\//.test(text), `${file} imports from src/data`).toBe(false);
    }
    for (const file of [...files('src/sim'), ...files('src/data')]) {
      const lines = readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line));
      for (const pattern of forbidden) {
        const hit = lines.find((line) => pattern.test(line));
        expect(hit, `${file} breaks the rule ${pattern}`).toBeUndefined();
      }
    }
  });
});
