/**
 * Challenges (docs/design.md section 12): optional goal cards for players
 * who want a target. Nothing is won or lost; a card is ticked off when what
 * it asks for has happened, by the means it allows.
 */
import type { ActionDef } from '../agent/actions.ts';
import type { Character } from '../agent/character.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR } from '../core/calendar.ts';
import { deedOf } from '../mind/secrets.ts';
import type { Sim } from '../sim.ts';
import type { Statement } from '../voice/grammar.ts';
import type { RitualDef, VoiceAct } from './week.ts';

export interface ChallengeDef {
  id: 'dinner' | 'reconcile' | 'tidy' | 'meltdown';
  title: string;
  /** `{parent}`, `{teen}` and `{child}` are the family's own. */
  text: string;
}

export const CHALLENGES: readonly ChallengeDef[] = [
  { id: 'dinner', title: 'Dinner for everyone', text: 'Get the whole family to dinner at the same time without a single command that day.' },
  { id: 'reconcile', title: 'Peace talks', text: 'Let {parent} and {teen} fall out, and bring them together again using only true statements.' },
  { id: 'tidy', title: 'Praise alone', text: 'Get {child} to clean something up through praise alone: no orders to clean, no scolding.' },
  { id: 'meltdown', title: 'Only lies', text: 'Cause a meltdown using only lies: for a whole day before it, nothing but untrue statements.' },
];

/** Who the cards are about: the first grown-up, the first teen and the first child. */
export function cast(sim: Sim): { parent: Character | null; teen: Character | null; child: Character | null } {
  const of = (stage: Character['stage']): Character | null => sim.characters.find((c) => c.stage === stage) ?? null;
  const child = of('child') ?? of('teen');
  return { parent: of('adult'), teen: of('teen') ?? of('child'), child };
}

export function challengeText(sim: Sim, def: ChallengeDef): string {
  const { parent, teen, child } = cast(sim);
  return def.text.replace('{parent}', parent?.name ?? 'a parent').replace('{teen}', teen?.name ?? 'a child').replace('{child}', child?.name ?? 'a child');
}

/** Whether what the Voice says is so, as the world stands. */
export function isTrue(sim: Sim, statement: Statement): boolean {
  if (statement.what === 'deed') return deedOf(sim, statement.deed)?.by === statement.culprit;
  const object = sim.world.objects[statement.object];
  if (!object) return false;
  if (statement.relation === 'works') return !object.broken === statement.value;
  if (statement.relation === 'holds') return object.stock > 0 === statement.value;
  return (object.items[statement.item ?? ''] ?? 0) > 0 === statement.value;
}

/** Keeps what the Voice did, for a few days. */
export function noteVoice(sim: Sim, kind: VoiceAct['kind'], who: number | null, action?: string): void {
  const log = sim.family.voiceLog;
  log.push(action === undefined ? { tick: sim.tick, kind, who } : { tick: sim.tick, kind, who, action });
  if (log.length > 400) log.splice(0, log.length - 400);
}

function meet(sim: Sim, id: ChallengeDef['id']): void {
  if (!sim.life || sim.family.challenges[id] !== undefined) return;
  sim.family.challenges[id] = sim.tick;
  const def = CHALLENGES.find((c) => c.id === id)!;
  sim.record('challenge', sim.characters[0]!, `Challenge met: ${def.title}.`, {});
}

/** Everyone at the table: and not one order since the morning. */
export function challengeDinner(sim: Sim, ritual: RitualDef): void {
  if (ritual.kind !== 'meal' || ritual.at < 12) return;
  const morning = sim.tick - (sim.tick % TICKS_PER_DAY);
  if (!sim.family.voiceLog.some((a) => a.kind === 'command' && a.tick >= morning)) meet(sim, 'dinner');
}

/** A meltdown, after a day of nothing but lies from the Voice. */
export function challengeMeltdown(sim: Sim): void {
  const day = sim.family.voiceLog.filter((a) => a.tick >= sim.tick - TICKS_PER_DAY);
  if (day.some((a) => a.kind === 'lie') && day.every((a) => a.kind === 'lie')) meet(sim, 'meltdown');
}

/** The child cleaned something up unasked: after praise, and never an order to clean or a scolding. */
export function challengeTidy(sim: Sim, c: Character, action: ActionDef, commanded: boolean): void {
  if (!sim.life || commanded || action.id !== 'clean' || c !== cast(sim).child) return;
  const mine = sim.family.voiceLog.filter((a) => a.who === c.id);
  const praised = mine.some((a) => a.kind === 'judge' && a.action === 'praise');
  const pushed = mine.some((a) => (a.kind === 'judge' && a.action === 'scold') || (a.kind === 'command' && a.action === 'clean'));
  if (praised && !pushed) meet(sim, 'tidy');
}

/** Once a game hour: have parent and teen fallen out, and are they friends again? */
export function updateChallenges(sim: Sim): void {
  if (!sim.life || sim.tick % TICKS_PER_GAME_HOUR !== 0) return;
  const family = sim.family;
  const { parent, teen } = cast(sim);
  if (!parent || !teen || parent === teen) return;
  const least = Math.min(parent.relations[teen.id]?.affinity ?? 0, teen.relations[parent.id]?.affinity ?? 0);
  if (family.oddsSince < 0) {
    if (least < 10) family.oddsSince = sim.tick;
    return;
  }
  if (least < 30) return;
  const since = family.voiceLog.filter((a) => a.tick >= family.oddsSince);
  if (since.some((a) => a.kind === 'truth') && !since.some((a) => a.kind === 'lie')) meet(sim, 'reconcile');
  family.oddsSince = -1;
}
