/**
 * Getting better at things, days when everything works, and what people do
 * when it all gets too much (docs/design.md sections 4.5 and 4.7).
 */
import type { ActionDef } from '../agent/actions.ts';
import type { Character } from '../agent/character.ts';
import { relieve } from '../agent/feelings.ts';
import { addMoodlet, endTask, startTask } from '../agent/life.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import type { Sim } from '../sim.ts';
import type { WorldObject } from '../world/types.ts';

export const SKILLS = ['cooking', 'handiness', 'fitness', 'gaming', 'music'] as const;
export type Skill = (typeof SKILLS)[number];
export type Skills = Record<Skill, number>;

/** Which hobby trains what. */
const TRAINS: Record<string, Skill> = {
  cooking: 'cooking',
  tinkering: 'handiness',
  rocketry: 'handiness',
  jogging: 'fitness',
  weights: 'fitness',
  trampoline: 'fitness',
  dancing: 'fitness',
  games: 'gaming',
  guitar: 'music',
  music: 'music',
};

function skillOf(action: ActionDef): Skill | null {
  if (action.id === 'repair') return 'handiness';
  if (action.id === 'cook-dinner' || action.id === 'bake' || action.id === 'grill') return 'cooking';
  return action.hobby ? (TRAINS[action.hobby] ?? null) : null;
}

function day(sim: Sim): number {
  return Math.floor(sim.tick / TICKS_PER_DAY);
}

/** One of those days when everything works (section 4.7). */
export function isGreatDay(sim: Sim, c: Character): boolean {
  return sim.life !== null && c.greatDay === day(sim);
}

/** Practice makes better: slowly, and more slowly the better they already are. */
export function practise(sim: Sim, c: Character, action: ActionDef, hours: number): void {
  if (!sim.life) return;
  const skill = skillOf(action);
  if (!skill) return;
  const before = c.skills[skill];
  if (before >= 10) return;
  const gain = hours * 0.12 * (1 - before / 12) * (isGreatDay(sim, c) ? 2 : 1) * (0.7 + c.attributes.intelligence * 0.05);
  c.skills[skill] = Math.min(10, before + gain);
  if (Math.floor(c.skills[skill]) > Math.floor(before)) {
    addMoodlet(sim, c, { id: 'skill', label: `getting better at ${skill}`, value: 5, hours: 6 });
    sim.record('skill', c, `${c.name} is getting better at ${skill} (${Math.floor(c.skills[skill])}).`, {});
  }
}

/** How much more fun a thing is to someone who is good at it. */
export function skillFun(c: Character, action: ActionDef): number {
  const skill = skillOf(action);
  return skill === 'gaming' || skill === 'music' ? 1 + c.skills[skill] * 0.02 : 1;
}

export type Coping = 'eat' | 'drink' | 'run' | 'hide';

/** How they let the pressure out (section 4.7): each in their own way. */
export function copingStyle(c: Character): Coping {
  if (c.quirks.includes('glutton')) return 'eat';
  if ((c.hobbies.jogging ?? 0) >= 60 || c.personality.activity >= 80) return 'run';
  if (c.stage === 'adult' && c.attributes.willpower <= 6 && c.keys.includes('liquor')) return 'drink';
  if (c.personality.extraversion <= 45) return 'hide';
  return 'eat';
}

const COPING: Record<Coping, { where: [string, string][]; text: string }> = {
  eat: { where: [['fridge', 'snack'], ['counter', 'sandwich']], text: 'is eating {his} way out of a bad day' },
  drink: { where: [['liquor_cabinet', 'drink']], text: 'has poured {him}self a drink. It has been that kind of day' },
  run: { where: [['shoe_rack', 'jog'], ['trampoline', 'jump'], ['weights', 'lift']], text: 'is running it off' },
  hide: { where: [['bed', 'nap'], ['double_bed', 'nap'], ['sofa', 'nap']], text: 'has shut {him}self away for a while' },
};

function nearest(sim: Sim, c: Character, type: string): WorldObject[] {
  return sim.world.objects
    .filter((o) => o.type.id === type && !o.broken && !o.hidden && (type !== 'bed' && type !== 'double_bed' ? true : o.index === c.bed))
    .sort((a, b) => Math.abs(a.level - c.level) * 40 + Math.hypot(a.x - c.x, a.y - c.y) - (Math.abs(b.level - c.level) * 40 + Math.hypot(b.x - c.x, b.y - c.y)) || a.index - b.index);
}

function cope(sim: Sim, c: Character): void {
  const style = copingStyle(c);
  for (const [type, actionId] of COPING[style].where) {
    const action = sim.catalog.find(type, actionId);
    if (!action) continue;
    for (const object of nearest(sim, c, type)) {
      if (c.task) endTask(sim, c, false);
      if (!startTask(sim, c, object, action, false, 'it has all got too much')) continue;
      c.coped = sim.tick;
      relieve(c, 12);
      const text = COPING[style].text.replace('{his}', c.sex === 'f' ? 'her' : 'his').replace('{him}', c.sex === 'f' ? 'her' : 'him');
      sim.record('coping', c, `${c.name} ${text}.`, {});
      return;
    }
  }
  // Nothing to turn to just now: they try again later.
  c.coped = sim.tick - 5 * TICKS_PER_GAME_HOUR;
}

/** Once a game minute. */
export function updateGrowth(sim: Sim): void {
  if (!sim.life) return;
  const hourly = sim.tick % TICKS_PER_GAME_HOUR === 0;
  const morning = sim.tick % TICKS_PER_DAY === 0;
  for (const c of sim.characters) {
    if (c.away) continue;
    if (hourly && !c.pose.asleep) {
      // A long stretch of good mood is what a great day grows out of.
      if (c.mood >= 35) c.goodHours++;
      else if (c.mood < 10) c.goodHours = Math.max(0, c.goodHours - 4);
    }
    if (morning && c.goodHours >= 20 && !c.sick && sim.rng.next() < 0.5) {
      c.goodHours = 0;
      c.greatDay = day(sim);
      addMoodlet(sim, c, { id: 'great-day', label: 'one of those days when everything works', value: 10, hours: 16 });
      sim.record('great-day', c, `${c.name} is having one of those days when everything works.`, {});
    }
    if (sim.tick % (10 * TICKS_PER_GAME_MINUTE) !== 0) continue;
    if (c.stress < 75 || c.meltdown || c.pose.asleep || c.outing || c.fire || c.task?.commanded) continue;
    if (sim.tick - c.coped < 6 * TICKS_PER_GAME_HOUR) continue;
    cope(sim, c);
  }
}
