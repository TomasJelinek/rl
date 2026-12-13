import type { PersonEdit } from '../data/custom.ts';
import type { Mark } from './life.ts';

/**
 * What the game keeps between visits (docs/design.md section 12): the
 * player's settings, saved games and a family of their own. Everything goes
 * through a small store, so the page can use the browser's and the tests a
 * plain one.
 */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A store that forgets when the page closes: for tests, and for browsers that will not keep anything. */
export function memoryStore(): Store {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  };
}

export interface Prefs {
  hints: boolean;
  alerts: boolean;
  autoPhoto: boolean;
  autosave: boolean;
  /** Hearts and thumbs-down, by character. */
  marks: Record<number, Mark>;
}

export const DEFAULT_PREFS: Prefs = { hints: true, alerts: true, autoPhoto: true, autosave: true, marks: {} };

const PREFS = 'household.prefs';
const FAMILY = 'household.family';
const SEED = 'household.seed';
const RESUME = 'household.resume';

export type Slot = 'save' | 'autosave';

/** A saved game: the simulation as text, and the family it was played with. */
export interface Saved {
  v: 1;
  /** "Tuesday 19:15, day 2" */
  when: string;
  /** When it was kept, by the clock on the wall: the later of two is the one to offer. */
  stamp: number;
  seed: number;
  family: PersonEdit[] | null;
  game: string;
}

function read(store: Store, key: string): unknown {
  try {
    const text = store.getItem(key);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function write(store: Store, key: string, value: unknown): boolean {
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Full, or not allowed: the game goes on without it.
    return false;
  }
}

export function loadPrefs(store: Store): Prefs {
  const raw = read(store, PREFS);
  const prefs: Prefs = { ...DEFAULT_PREFS, marks: {} };
  if (typeof raw !== 'object' || raw === null) return prefs;
  const given = raw as Partial<Record<keyof Prefs, unknown>>;
  for (const key of ['hints', 'alerts', 'autoPhoto', 'autosave'] as const) if (typeof given[key] === 'boolean') prefs[key] = given[key];
  if (typeof given.marks === 'object' && given.marks !== null) {
    for (const [id, mark] of Object.entries(given.marks)) if (mark === 'favourite' || mark === 'villain') prefs.marks[Number(id)] = mark;
  }
  return prefs;
}

export function savePrefs(store: Store, prefs: Prefs): void {
  write(store, PREFS, prefs);
}

export function writeSave(store: Store, slot: Slot, saved: Saved): boolean {
  return write(store, `household.${slot}`, saved);
}

export function readSave(store: Store, slot: Slot): Saved | null {
  const raw = read(store, `household.${slot}`) as Partial<Saved> | null;
  if (!raw || raw.v !== 1 || typeof raw.game !== 'string' || typeof raw.when !== 'string') return null;
  return { v: 1, when: raw.when, stamp: typeof raw.stamp === 'number' ? raw.stamp : 0, seed: typeof raw.seed === 'number' ? raw.seed : 1, family: Array.isArray(raw.family) ? (raw.family as PersonEdit[]) : null, game: raw.game };
}

/** The game kept last, by hand or in the morning: the one to offer when the page opens. */
export function latestSave(store: Store): Slot | null {
  const byHand = readSave(store, 'save');
  const morning = readSave(store, 'autosave');
  if (byHand && morning) return morning.stamp > byHand.stamp ? 'autosave' : 'save';
  return byHand ? 'save' : morning ? 'autosave' : null;
}

/** The family the next new game starts with, as the editor left it. Null: the family the game came with. */
export function readFamily(store: Store): unknown {
  return read(store, FAMILY);
}

export function writeFamily(store: Store, family: PersonEdit[] | null): boolean {
  if (family) return write(store, FAMILY, family);
  try {
    store.removeItem(FAMILY);
    return true;
  } catch {
    return false;
  }
}

export function readSeed(store: Store): number {
  const seed = read(store, SEED);
  return typeof seed === 'number' && Number.isInteger(seed) && seed > 0 ? seed : 1;
}

export function writeSeed(store: Store, seed: number): boolean {
  return write(store, SEED, seed);
}

/** Which saved game to open when the page next loads: asked for once, then forgotten. */
export function askResume(store: Store, slot: Slot): boolean {
  return write(store, RESUME, slot);
}

export function takeResume(store: Store): Slot | null {
  const slot = read(store, RESUME);
  store.removeItem(RESUME);
  return slot === 'save' || slot === 'autosave' ? slot : null;
}
