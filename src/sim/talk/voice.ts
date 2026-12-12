import { energyState, hasQuirk, type Character } from '../agent/character.ts';
import { attitudeTo } from '../mind/mind.ts';
import type { Sim } from '../sim.ts';
import type { Register, WordChooser } from './lexicon.ts';

/**
 * A speech profile (docs/design.md section 8.3): everything that makes one
 * person's sentence differ from another's for the same thought. Nothing in it
 * is stored: it is read off age, temper and the state they are in.
 */
export interface Voice extends WordChooser {
  /** 0 terse ("TV?") .. 1 rambling, with reasons and asides. */
  chatty: number;
  /** 0 "Move." .. 1 "Could you please move?" Kindness, and how they feel about the listener. */
  polite: number;
  /** 0 cool .. 1 boiling: exclamations and stronger words. */
  heat: number;
  child: boolean;
  teen: boolean;
  /** How often they say "I'm" for "I am". */
  contracts: number;
  /** Given to saying a bad thing with a good word. */
  sarcastic: boolean;
  /** Half asleep: shorter, and trailing off. */
  mumbling: boolean;
  /** Pet words, in lower case. */
  pet: string[];
  catchphrase: string | null;
}

const CONTRACTS: Record<Register, number> = { neutral: 0.5, childish: 0.6, teen: 0.7, formal: 0, rough: 0.75 };

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function registerOf(c: Character): Register {
  if (c.speech.register) return c.speech.register;
  if (c.stage === 'child') return 'childish';
  if (c.stage === 'teen') return 'teen';
  return hasQuirk(c, 'abrasive') ? 'rough' : 'neutral';
}

/** How many words they know: age first, a good head second. */
export function vocabulary(c: Character): 1 | 2 | 3 {
  const base = c.stage === 'child' ? 1 : c.stage === 'teen' ? 2 : 3;
  return Math.min(3, base + (c.stage !== 'adult' && c.attributes.intelligence >= 8 ? 1 : 0)) as 1 | 2 | 3;
}

export function voiceOf(sim: Sim, c: Character, listener: Character | null): Voice {
  const energy = energyState(c);
  const mumbling = energy === 'sleepy' || energy === 'exhausted';
  let chatty = c.personality.extraversion / 100;
  if (mumbling) chatty -= 0.25;
  if (c.mood < -30) chatty -= 0.15;
  let polite = c.personality.kindness / 100;
  if (listener) {
    const about = attitudeTo(sim, c, listener).word;
    if (about === 'devoted' || about === 'warm') polite += 0.15;
    else if (about === 'cold' || about === 'hostile') polite -= 0.3;
  }
  if (c.stress > 60) polite -= 0.15;
  const heat = ((100 - c.personality.calm) / 100) * 0.5 + (c.stress / 100) * 0.5 + (c.mood < -30 ? 0.15 : 0);
  const register = registerOf(c);
  return {
    register,
    level: vocabulary(c),
    learnt: c.words,
    chatty: clamp01(chatty),
    polite: clamp01(polite),
    heat: clamp01(heat),
    child: c.stage === 'child',
    teen: c.stage === 'teen',
    contracts: CONTRACTS[register],
    sarcastic: (c.personality.kindness < 45 || c.stage === 'teen') && c.mood < 20,
    mumbling,
    pet: (c.speech.pet ?? []).map((word) => word.toLowerCase()),
    catchphrase: c.speech.catchphrase ?? null,
  };
}
