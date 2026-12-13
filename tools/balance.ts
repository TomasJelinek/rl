/**
 * Balance report: runs some game days with no graphics and prints, for each
 * member of the family, where the hours went, the lowest each need got, mood
 * and Stress, and then the Chronicle: what happened that was worth telling.
 *
 *   npm run balance -- --days 7 --seed 1
 *   npm run balance -- --days 7 --seed 1 --chronicle     (every entry, not only the counts)
 *   npm run balance -- --days 1 --seed 1 --talk          (everything that was said)
 *   npm run balance -- --days 7 --seed 1 --plain         (no jobs, no school, no Director: the house on its own)
 */
import { ADVERTS } from '../src/data/actions.ts';
import { NOVAK_THINGS } from '../src/data/belongings.ts';
import { NOVAKS } from '../src/data/families.ts';
import { NOVAK_LIFE } from '../src/data/life.ts';
import { EN } from '../src/data/lang/en.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { actionOf } from '../src/sim/agent/life.ts';
import { NEEDS, NEED_INFO, type Need } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, dateAtTick, formatClock } from '../src/sim/core/calendar.ts';
import { householdMoney } from '../src/sim/family/week.ts';
import { SKILLS } from '../src/sim/family/growth.ts';
import { Sim } from '../src/sim/sim.ts';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const days = arg('days', 7);
const seed = arg('seed', 1);
const showChronicle = process.argv.includes('--chronicle');
const showTalk = process.argv.includes('--talk');

const sim = new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed, language: EN, belongings: NOVAK_THINGS, life: process.argv.includes('--plain') ? undefined : NOVAK_LIFE });

interface Report {
  ticksBy: Map<string, number>;
  lowest: Record<Need, number>;
  moodSum: number;
  stressSum: number;
  stressMax: number;
}

const reports: Report[] = sim.characters.map(() => {
  const lowest = {} as Record<Need, number>;
  for (const need of NEEDS) lowest[need] = 100;
  return { ticksBy: new Map(), lowest, moodSum: 0, stressSum: 0, stressMax: 0 };
});

const total = days * TICKS_PER_DAY;
const transcript: string[] = [];
let heard = 0;
const wordsBy = sim.characters.map(() => 0);
/** Evenings out, and how many of them ended after the curfew. */
const wasOut = sim.characters.map(() => false);
let eveningsOut = 0;
let lateHome = 0;
for (let t = 0; t < total; t++) {
  sim.step();
  // The log of what was said only keeps the latest: note each thing as it is said.
  while (heard < sim.saidCount) {
    const said = sim.said[sim.said.length - (sim.saidCount - heard)];
    heard++;
    if (!said) continue;
    wordsBy[said.speaker]! += 1;
    if (!showTalk) continue;
    const date = dateAtTick(said.tick);
    const to = said.to === null ? '' : ` to ${sim.characters[said.to]!.name}`;
    transcript.push(`  ${date.weekday.slice(0, 3)} ${formatClock(date)}  ${sim.characters[said.speaker]!.name}${to}: ${said.text}${said.gesture ? ` ${said.gesture}` : ''}`);
  }
  for (const c of sim.characters) {
    const report = reports[c.id]!;
    const task = c.task;
    let key: string;
    const out = c.away?.kind === 'out';
    if (out && !wasOut[c.id]) eveningsOut++;
    if (!out && wasOut[c.id] && (c.evening?.late ?? 0) > 10) lateHome++;
    wasOut[c.id] = out;
    if (c.away) key = c.away.kind === 'shop' ? 'Out shopping' : c.away.kind === 'work' ? 'At work' : c.away.kind === 'out' ? 'Out for the evening' : 'At school';
    else if (!task) key = c.route.length > 0 ? 'Walking' : 'Idle';
    else if (task.phase === 'waiting') key = 'Waiting for the bathroom';
    else if (task.phase === 'going') key = 'Walking';
    else key = actionOf(sim, task).label.replace('{name}', task.person === null ? 'things' : 'someone');
    report.ticksBy.set(key, (report.ticksBy.get(key) ?? 0) + 1);
    for (const need of NEEDS) if (c.needs[need] < report.lowest[need]) report.lowest[need] = c.needs[need];
    report.moodSum += c.mood;
    report.stressSum += c.stress;
    if (c.stress > report.stressMax) report.stressMax = c.stress;
  }
}

console.log(`Seed ${seed}, ${days} game days.`);
for (const c of sim.characters) {
  const report = reports[c.id]!;
  console.log(`\n##### ${c.name} ${c.surname} (${c.age}, ${c.job.toLowerCase()})`);
  const rows = [...report.ticksBy.entries()].sort((a, b) => b[1] - a[1]).slice(0, process.argv.includes("--all") ? 40 : 12);
  for (const [label, ticks] of rows) {
    const hours = ticks / TICKS_PER_GAME_HOUR / days;
    if (hours >= 0.05) console.log(`  ${hours.toFixed(1).padStart(5)} h a day  ${label}`);
  }
  console.log(`  Lowest: ${NEEDS.map((n) => `${NEED_INFO[n].label} ${Math.round(report.lowest[n])}`).join(', ')}`);
  console.log(`  Mood on average ${Math.round(report.moodSum / total)}; Stress on average ${Math.round(report.stressSum / total)}, at most ${Math.round(report.stressMax)}`);
  const others = sim.characters.filter((o) => o !== c).map((o) => `${o.name} ${Math.round(c.relations[o.id]?.affinity ?? 0)}`);
  console.log(`  Affinity: ${others.join(', ')}`);
}

console.log('\n##### The Chronicle');
const counts = new Map<string, number>();
for (const entry of sim.chronicle) counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + 1);
console.log(`  ${[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([kind, n]) => `${kind} ×${n}`).join(', ') || 'nothing'}`);
console.log(`  Not in the Chronicle: no-route ×${sim.countOf('no-route')}, refused ×${sim.countOf('refused')}, chats ×${sim.countOf('chat')}`);
console.log(`  Said: ${sim.characters.map((c) => `${c.name} ×${wordsBy[c.id]}`).join(', ')}; deals ×${sim.countOf('deal')}, kept ×${sim.countOf('deal-kept')}, broken ×${sim.countOf('deal-broken')}, leave given ×${sim.countOf('allowed')}, refused ×${sim.countOf('forbade')}, homework ×${sim.countOf('homework')}, words learnt ×${sim.countOf('learnt') + sim.countOf('word')}`);
const n = (kind: Parameters<typeof sim.countOf>[0]): number => sim.countOf(kind);
console.log(`  Truth and lies: deeds ×${sim.deedCount} (secret still ×${sim.deeds.filter((d) => !sim.characters.some((c) => c.id !== d.by && c.beliefs.some((b) => b.subject === `deed:${d.id}` && b.object === String(d.by)))).length}), cases ×${n('case')}, asked ×${n('asked')}, accused ×${n('accused')}, confessed ×${n('confessed')}, told off ×${n('told-off')}, unsolved ×${n('unsolved')}, lies found out ×${n('lie')}, gossip ×${n('gossip')}, blackmail ×${n('blackmail')}, told on ×${n('told-on')}`);
console.log(`  The Voice: appeals ×${n('appeal')} (unanswered ×${n('appeal-ignored')}), said ×${n('voice')}, answered ×${n('answered')}, promises kept ×${n('promise-kept')}, broken ×${n('promise-broken')}, praised ×${n('praised')}, scolded ×${n('scolded')}; Trust in the Voice: ${sim.characters.map((c) => `${c.name} ${Math.round(c.voiceTrust)}`).join(', ')}`);
console.log(
  `  Things: locked up ×${n('locked-up')}, unlocked ×${n('unlocked')}, locked out ×${n('locked-out')}, let in ×${n('let-in')}, climbed in ×${n('climbed-in')}, slept out ×${n('slept-out')}, raids ×${n('sneaked-out')}, put back ×${n('put-back')}, punished ×${n('punished')}, missed ×${n('missed')}, taken ×${n('took')}, given ×${n('gave')}, dropped ×${n('dropped')}, returned ×${n('returned')}; carried: ${sim.characters.map((c) => `${c.name} ${sim.items.filter((i) => i.place.at === 'pocket' && i.place.who === c.id).map((i) => i.icon).join('') || '-'}`).join(', ')}; lying about ×${sim.items.filter((i) => i.place.at === 'floor').length}`,
);
console.log(`  Humour: jokes ×${n('joke')}, laughs ×${n('laughed')}, offended ×${n('offended')}, sided ×${n('sided')}, running jokes ×${n('running-joke')}, prank wars ×${n('prank-war')}, nicknames: ${sim.nicknames.map((k) => `${k.name} (${sim.characters[k.of]!.name}${k.stuck ? ', stuck' : ''})`).join(', ') || 'none'}`);
if (sim.life) {
  const stores = sim.world.objects.filter((o) => o.type.stock).map((o) => `${o.stock}/${o.type.stock}`).join(', ');
  console.log(
    `  The week: left ×${n('left')}, came home ×${n('came-home')}, stayed home ×${n('stayed-home')}, never got out ×${n('short')}, work news ×${n('work')}, school news ×${n('school')}, reports read ×${n('report')}; dinners and the like: all there ×${n('ritual')}, some ×${n('ritual-part')}, missed by someone ×${n('missed-ritual')}, no dinner ×${n('no-dinner')}; sent to bed ×${n('bedtime')}`,
  );
  console.log(`  Money: ${Math.round(householdMoney(sim))} in the house and the bank (bank ${Math.round(sim.family.bank)}), wages ×${n('wages')}, bills ×${n('bills')}, pocket money ×${n('pocket-money')}, shopping ×${n('shopped')}; stores ${stores}`);
  console.log(
    `  Growing: skills ${sim.characters.map((c) => `${c.name} ${SKILLS.filter((s) => c.skills[s] >= 0.05).map((s) => `${s} ${c.skills[s].toFixed(1)}`).join(' ') || '-'}`).join('; ')}; great days ×${n('great-day')}, coping ×${n('coping')}, meltdowns ×${n('meltdown')}`,
  );
  if (sim.life.chores) {
    console.log(
      `  Chores: handed out ×${n('rota')}, done ×${n('chore')}, told to ×${n('chore-told')}, said it was done ×${n('chore-claimed')}, left undone ×${n('chore-skipped')}, unfair ×${n('unfair')}; this week ${sim.characters.map((c) => `${c.name} ${sim.family.choresDone[c.id] ?? 0}`).join(', ')}`,
    );
  }
  if (sim.life.evenings) {
    console.log(`  Evenings out: went out ×${eveningsOut}, home late ×${lateHome}, asked and the like ×${n('evening')}, curfew matters ×${n('curfew')}, climbed out ×${n('slipped-out')}, got away with it ×${n('got-away')}, grounded ×${n('grounded')}`);
  }
  console.log(`  Dreams: dreamt ×${n('dream')}, told ×${n('dream-told')}, talked in their sleep ×${n('mumbled') + n('sleep-talk')} (heard ×${n('sleep-talk')}), whispered to ×${n('whispered')}`);
  console.log(
    `  The Director (${sim.family.director}): events ×${n('director')}, power cuts ×${n('power')}, storms ×${n('storm')}, scuffles ×${n('scuffle')}, separated ×${n('separated')}, fires ×${n('fire')}, doused ×${n('doused')}, burnt out ×${n('burnt-out')}, brigade ×${n('brigade')}; challenges met ×${n('challenge')}: ${Object.keys(sim.family.challenges).join(', ') || 'none'}`,
  );
}
if (showTalk) {
  console.log('\n##### What was said');
  for (const line of transcript) console.log(line);
}
if (showChronicle) {
  for (const entry of sim.chronicle) {
    const date = dateAtTick(entry.tick);
    console.log(`  ${date.weekday.slice(0, 3)} ${formatClock(date)}  ${entry.text}`);
  }
}
