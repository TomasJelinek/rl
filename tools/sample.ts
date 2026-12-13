/**
 * The sentence sampler: says one of every kind of thing in the voices of the
 * family, and marks whatever does not read as English.
 *
 *   npm run sample -- --n 200 --seed 1
 *   npm run sample -- --n 60 --who Ema          (one speaker only)
 */
import { ADVERTS } from '../src/data/actions.ts';
import { NOVAK_THINGS } from '../src/data/belongings.ts';
import { NOVAKS } from '../src/data/families.ts';
import { EN } from '../src/data/lang/en.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { Rng } from '../src/sim/core/rng.ts';
import { Sim } from '../src/sim/sim.ts';
import { faults } from '../src/sim/talk/grammar.ts';
import { realise } from '../src/sim/talk/realise.ts';
import { sampleThoughts } from '../src/sim/talk/sample.ts';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const n = arg('n', 200);
const seed = arg('seed', 1);
const whoAt = process.argv.indexOf('--who');
const who = whoAt >= 0 ? process.argv[whoAt + 1] : undefined;

const sim = new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed, language: EN, belongings: NOVAK_THINGS, autonomy: false });
const rng = new Rng(seed);
const all = sampleThoughts(sim).filter((s) => !who || s.speaker.name === who);
let bad = 0;
for (let i = 0; i < n; i++) {
  const sample = rng.pick(all);
  const spoken = realise(sim, sim.lang!, sample.speaker, sample.thoughts, { listener: sample.listener, it: sample.it ?? null, here: sample.here ?? null }, rng);
  const to = sample.listener ? ` to ${sample.listener.name}` : '';
  const what = sample.thoughts.map((t) => t.act + (t.kind ? `:${t.kind}` : '')).join('+');
  if (!spoken) {
    bad++;
    console.log(`✗ ${sample.speaker.name}${to}  [${what}]  no pattern fits`);
    continue;
  }
  const wrong = spoken.sentences.flatMap((sentence) => faults(sentence));
  if (wrong.length > 0) bad++;
  console.log(`${wrong.length > 0 ? '✗' : ' '} ${sample.speaker.name.padEnd(6)}${to.padEnd(10)} ${spoken.text}${wrong.length > 0 ? `   ← ${wrong.join(', ')}` : ''}   [${what}]`);
}
console.log(`\n${n - bad} of ${n} read as English.`);
