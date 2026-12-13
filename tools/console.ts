/**
 * Text console: runs the simulation with no graphics and prints what happens.
 *
 *   npm run console -- --days 1 --seed 7
 *   npm run console -- --days 1 --walk     (also prints every door and arrival)
 *
 * The Chronicle and conversations will print here as they arrive.
 */
import { ADVERTS } from '../src/data/actions.ts';
import { NOVAK_THINGS } from '../src/data/belongings.ts';
import { NOVAKS } from '../src/data/families.ts';
import { NOVAK_LIFE } from '../src/data/life.ts';
import { EN } from '../src/data/lang/en.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { TICKS_PER_DAY, dateAtTick, formatClock } from '../src/sim/core/calendar.ts';
import { Sim } from '../src/sim/sim.ts';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const days = arg('days', 1);
const seed = arg('seed', 1);
const showWalking = process.argv.includes('--walk');
const WALKING = new Set(['set-out', 'arrived', 'door-opened', 'door-closed']);

const sim = new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed, language: EN, belongings: NOVAK_THINGS, life: process.argv.includes('--plain') ? undefined : NOVAK_LIFE });

let printed = 0;
let lastDay = 0;
const started = performance.now();

for (let tick = 0; tick < days * TICKS_PER_DAY; tick++) {
  sim.step();
  const date = sim.date;
  if (date.day !== lastDay) {
    lastDay = date.day;
    console.log(`\n=== ${date.weekday} · ${date.season} · Year ${date.year} · Day ${date.day} ===`);
  }
  while (printed < sim.eventCount) {
    const event = sim.events[sim.events.length - (sim.eventCount - printed)];
    printed++;
    if (event && (showWalking || !WALKING.has(event.kind))) {
      console.log(`${formatClock(dateAtTick(event.tick))}  ${event.text}`);
    }
  }
}

const seconds = (performance.now() - started) / 1000;
const ticks = days * TICKS_PER_DAY;
console.log(
  `\n${days} game day(s): ${ticks} ticks in ${seconds.toFixed(2)} s = ` +
    `${Math.round(ticks / seconds)} ticks per second (30x speed needs 600).`,
);
