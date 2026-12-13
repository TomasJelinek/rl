import type { ItemDef } from '../sim/things/items.ts';

/**
 * What the Novaks own and carry (docs/design.md sections 6.2 and 10.2).
 * Viktor keeps every key on him; Hana leaves her purse on the sideboard; the
 * spare key is under the flowers by the door, where the grown-ups and Ema
 * know to look.
 */
export const NOVAK_THINGS: readonly ItemDef[] = [
  { kind: 'key', noun: 'house key', icon: '🔑', owner: 'Viktor', opens: 'house' },
  { kind: 'key', noun: 'shed key', icon: '🗝️', owner: 'Viktor', opens: 'shed' },
  { kind: 'key', noun: 'cabinet key', icon: '🗝️', owner: 'Viktor', opens: 'liquor' },
  { kind: 'wallet', noun: 'wallet', icon: '👛', owner: 'Viktor', cash: 40 },
  { kind: 'key', noun: 'house key', icon: '🔑', owner: 'Hana', opens: 'house' },
  { kind: 'wallet', noun: 'purse', icon: '👛', owner: 'Hana', cash: 60, in: 'sideboard' },
  { kind: 'key', noun: 'house key', icon: '🔑', owner: 'Ema', opens: 'house' },
  { kind: 'wallet', noun: 'wallet', icon: '👛', owner: 'Ema', cash: 15 },
  { kind: 'sweets', noun: 'sweets', icon: '🍬', owner: 'Tom', count: 8, in: 'bed' },
  { kind: 'piggy', noun: 'piggy bank', icon: '🐖', owner: 'Tom', cash: 12, in: 'bed' },
  { kind: 'key', noun: 'spare key', icon: '🔑', opens: 'house', in: 'flower_bed', known: 'grown' },
  { kind: 'jar', noun: 'cash jar', icon: '🫙', cash: 30, in: 'sideboard' },
];
