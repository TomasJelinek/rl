/**
 * Balance report: runs some game days with no graphics and prints, per
 * character and day, the hours spent on each activity, the lowest each need
 * got, and the notable events.
 *
 *   npm run balance -- --days 3 --seed 1
 */
import { ADVERTS } from '../src/data/actions.ts';
import { NOVAKS } from '../src/data/families.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { actionOf } from '../src/sim/agent/life.ts';
import { NEEDS, NEED_INFO, type Need } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, dateAtTick } from '../src/sim/core/calendar.ts';
import { Sim } from '../src/sim/sim.ts';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const days = arg('days', 3);
const seed = arg('seed', 1);
const NOTABLE = ['accident', 'collapsed', 'broke', 'repaired', 'cleaned', 'refused', 'no-route'];

const sim = new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed });

interface DayReport {
  title: string;
  ticksBy: Map<string, number>;
  lowest: Record<Need, number>;
  moodSum: number;
  events: Map<string, number>;
}

function newDay(title: string): DayReport {
  const lowest = {} as Record<Need, number>;
  for (const need of NEEDS) lowest[need] = 100;
  return { title, ticksBy: new Map(), lowest, moodSum: 0, events: new Map() };
}

for (const c of sim.characters) {
  const reports: DayReport[] = [];
  let seen = 0;
  // One character for now; with more, each needs their own run of the same seed.
  for (let day = 0; day < days; day++) {
    const date = dateAtTick(sim.tick);
    const report = newDay(`${date.weekday}, day ${date.day} (from ${String(date.hour).padStart(2, '0')}:00)`);
    for (let t = 0; t < TICKS_PER_DAY; t++) {
      sim.step();
      const task = c.task;
      const key = task ? (task.phase === 'doing' ? actionOf(sim, task).label.replace('{name}', 'things') : 'Walking') : c.route.length > 0 ? 'Walking' : 'Idle';
      report.ticksBy.set(key, (report.ticksBy.get(key) ?? 0) + 1);
      for (const need of NEEDS) if (c.needs[need] < report.lowest[need]) report.lowest[need] = c.needs[need];
      report.moodSum += c.mood;
      while (seen < sim.eventCount) {
        const event = sim.events[sim.events.length - (sim.eventCount - seen)];
        seen++;
        if (event && event.character === c.id && NOTABLE.includes(event.kind)) {
          report.events.set(event.kind, (report.events.get(event.kind) ?? 0) + 1);
        }
      }
    }
    reports.push(report);
  }

  console.log(`\n##### ${c.name} ${c.surname}, seed ${seed}`);
  for (const report of reports) {
    console.log(`\n--- ${report.title}`);
    const rows = [...report.ticksBy.entries()].sort((a, b) => b[1] - a[1]);
    for (const [label, ticks] of rows) {
      const hours = ticks / TICKS_PER_GAME_HOUR;
      if (hours >= 0.05) console.log(`  ${hours.toFixed(1).padStart(5)} h  ${label}`);
    }
    console.log(`  Lowest: ${NEEDS.map((n) => `${NEED_INFO[n].label} ${Math.round(report.lowest[n])}`).join(', ')}`);
    console.log(`  Average mood: ${Math.round(report.moodSum / TICKS_PER_DAY)}`);
    const events = [...report.events.entries()].map(([kind, n]) => `${kind} ×${n}`).join(', ');
    console.log(`  Events: ${events || 'none'}`);
  }
}
