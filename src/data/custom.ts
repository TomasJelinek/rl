import type { HairStyle, HumourStyle, PersonDef, Quirk } from '../sim/agent/character.ts';
import type { LifeData } from '../sim/family/week.ts';
import type { ItemDef } from '../sim/things/items.ts';
import type { MapData, ObjectTypeDef } from '../sim/world/types.ts';

/**
 * A family of the player's own making (docs/design.md section 11): the four
 * people of the house with other names, looks, attributes, personalities,
 * quirks, hobbies and humour. Who they are to each other, where they work
 * and what they own stays as it is, and follows them under their new names:
 * their rooms, their doors, their jobs, their pocket money, their things.
 */
export interface PersonEdit {
  name: string;
  shirt: number;
  trousers: number;
  skin: number;
  hair: number;
  hairStyle: HairStyle | null;
  attributes: PersonDef['attributes'];
  personality: PersonDef['personality'];
  quirks: Quirk[];
  hobbies: Record<string, number>;
  humour: HumourStyle;
}

export interface Household {
  people: readonly PersonDef[];
  things: readonly ItemDef[];
  life: LifeData;
  map: MapData;
  objectTypes: readonly ObjectTypeDef[];
}

export const QUIRKS: readonly Quirk[] = ['night-owl', 'glutton', 'prankster', 'abrasive', 'grudge-holder', 'daredevil', 'snorer'];
export const HUMOUR_STYLES: readonly HumourStyle[] = ['silly', 'teasing', 'sarcastic', 'dry', 'pranks', 'self-mocking', 'mean', 'dad'];
export const HAIR_STYLES: readonly HairStyle[] = ['short', 'bob', 'long', 'spiky'];
/** Most quirks anyone may have: a person is not a list of oddities. */
export const MOST_QUIRKS = 3;
const NAME = /^[A-Z][a-z]{1,9}$/;

/** What the editor starts from: the people as they are. */
export function editsOf(people: readonly PersonDef[]): PersonEdit[] {
  return people.map((p) => ({
    name: p.name,
    shirt: p.look.shirt,
    trousers: p.look.trousers,
    skin: p.look.skin,
    hair: p.look.hair,
    hairStyle: p.look.hairStyle ?? null,
    attributes: { ...p.attributes },
    personality: { ...p.personality },
    quirks: [...p.quirks],
    hobbies: { ...p.hobbies },
    humour: p.humour?.style ?? 'silly',
  }));
}

/** "ema" and " EMA " are both Ema. */
export function tidyName(text: string): string {
  const letters = text.replace(/[^A-Za-z]/g, '').slice(0, 10);
  return letters.charAt(0).toUpperCase() + letters.slice(1).toLowerCase();
}

/** Why a set of names will not do, or null. */
export function nameProblem(names: readonly string[]): string | null {
  for (const name of names) if (!NAME.test(name)) return `"${name || '…'}" is not a name: two to ten letters, please.`;
  if (new Set(names).size !== names.length) return 'Two people cannot share a name.';
  return null;
}

function colour(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff ? value : fallback;
}

function within(value: unknown, low: number, high: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : fallback;
}

/**
 * Edits as they come back from where they were kept: anything out of range
 * is brought into it, anything unknown falls back to the person as they
 * were. Null if it is not a family of this size at all.
 */
export function cleanEdits(raw: unknown, base: readonly PersonDef[], hobbies: readonly string[]): PersonEdit[] | null {
  if (!Array.isArray(raw) || raw.length !== base.length) return null;
  const start = editsOf(base);
  const edits = raw.map((entry, i): PersonEdit => {
    const from = start[i]!;
    const e = (typeof entry === 'object' && entry !== null ? entry : {}) as Partial<Record<keyof PersonEdit, unknown>>;
    const attributes = { ...from.attributes };
    for (const key of Object.keys(attributes) as (keyof typeof attributes)[]) attributes[key] = within((e.attributes as Record<string, unknown> | undefined)?.[key], 1, 10, attributes[key]);
    const personality = { ...from.personality };
    for (const key of Object.keys(personality) as (keyof typeof personality)[]) personality[key] = within((e.personality as Record<string, unknown> | undefined)?.[key], 0, 100, personality[key]);
    const liked: Record<string, number> = {};
    const given = typeof e.hobbies === 'object' && e.hobbies !== null ? (e.hobbies as Record<string, unknown>) : from.hobbies;
    for (const hobby of hobbies) {
      const value = within(given[hobby], 0, 100, 0);
      if (value > 0) liked[hobby] = value;
    }
    const quirks = Array.isArray(e.quirks) ? QUIRKS.filter((q) => (e.quirks as unknown[]).includes(q)).slice(0, MOST_QUIRKS) : from.quirks;
    const name = typeof e.name === 'string' ? tidyName(e.name) : from.name;
    return {
      name: NAME.test(name) ? name : from.name,
      shirt: colour(e.shirt, from.shirt),
      trousers: colour(e.trousers, from.trousers),
      skin: colour(e.skin, from.skin),
      hair: colour(e.hair, from.hair),
      hairStyle: HAIR_STYLES.includes(e.hairStyle as HairStyle) ? (e.hairStyle as HairStyle) : from.hairStyle,
      attributes,
      personality,
      quirks,
      hobbies: liked,
      humour: HUMOUR_STYLES.includes(e.humour as HumourStyle) ? (e.humour as HumourStyle) : from.humour,
    };
  });
  // Two with the same name: everyone keeps the name they had.
  if (nameProblem(edits.map((e) => e.name))) edits.forEach((e, i) => (e.name = start[i]!.name));
  return edits;
}

/** The household with the edits made: every place a name was written follows the new one. */
export function customHousehold(base: Household, edits: readonly PersonEdit[] | null): Household {
  if (!edits || edits.length !== base.people.length) return base;
  const renamed = new Map(base.people.map((p, i) => [p.name, edits[i]!.name]));
  const rename = (name: string): string => renamed.get(name) ?? name;
  const keys = <T>(record: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(record ?? {}).map(([name, value]) => [rename(name), value]));
  /** "Tom's room" is Max's room once Tom is Max. In one go: two people may have swapped names. */
  const possessive = (text: string): string => text.replace(/\b([A-Z][a-z]+)'s\b/g, (_, name: string) => `${rename(name)}'s`);
  const people = base.people.map((p, i): PersonDef => {
    const e = edits[i]!;
    return {
      ...p,
      name: e.name,
      // Their own colour is the colour they wear (section 4.11).
      color: e.shirt,
      look: { ...p.look, shirt: e.shirt, trousers: e.trousers, skin: e.skin, hair: e.hair, ...(e.hairStyle ? { hairStyle: e.hairStyle } : {}) },
      attributes: { ...e.attributes },
      personality: { ...e.personality },
      quirks: [...e.quirks],
      hobbies: { ...e.hobbies },
      ...(p.family ? { family: keys(p.family) } : {}),
      humour: { style: e.humour, sore: p.humour?.sore ?? [] },
    };
  });
  return {
    people,
    things: base.things.map((item) => (item.owner ? { ...item, owner: rename(item.owner) } : item)),
    life: { ...base.life, jobs: keys(base.life.jobs), pocketMoney: keys(base.life.pocketMoney) },
    map: {
      ...base.map,
      rooms: base.map.rooms.map((room) => ({ ...room, name: possessive(room.name), ...(room.owners ? { owners: room.owners.map(rename) } : {}) })),
      doors: base.map.doors.map((door) => (door.name ? { ...door, name: possessive(door.name) } : door)),
    },
    objectTypes: base.objectTypes.map((type) => ({ ...type, name: possessive(type.name) })),
  };
}
