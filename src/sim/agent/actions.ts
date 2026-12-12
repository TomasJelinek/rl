import type { ObjectTypeDef, WorldObject } from '../world/types.ts';
import { NEEDS, type Need } from './needs.ts';

export type PoseKind = 'stand' | 'use' | 'sit' | 'lie';

export interface MoodletDef {
  id: string;
  /** Shown as a reason for the mood: "enjoyed a good meal". */
  label: string;
  value: number;
  hours: number;
}

/**
 * Something a character can do at an object: the object's advert
 * (docs/design.md section 3) together with how the action plays out.
 */
export interface ActionDef {
  id: string;
  /** For the command menu, as an order: "Have a snack". `{name}` is the object. */
  label: string;
  /** For the status line, after "Viktor is": "having a snack". `{name}` is the object. */
  doing: string;
  /** The thought bubble. */
  icon: string;
  /** How long it takes, in game minutes. */
  minutes: number;
  /** What it does to the needs over the whole action. */
  effects: Partial<Record<Need, number>>;
  /** Carry on until this need is full; `minutes` is then the longest it may take. */
  until?: Need;
  pose?: PoseKind;
  /** The character is on the object (a bed, a chair, the bathtub), not in front of it. */
  on?: boolean;
  /** Sit on one of these object types in the same room while doing it (watching TV). */
  seat?: string[];
  /** How much dirtier the object gets each time. */
  dirt?: number;
  /** Other objects in the same room that get dirtier: the dishes end up in the sink. */
  dirties?: { type: string; amount: number }[];
  /** Cleans objects of these types in the same room (the dishwasher). */
  cleans?: string[];
  moodlet?: MoodletDef;
  /** A second stage at the nearest object of another type: cook, then eat at a chair. */
  then?: { type: string; action: string };
  /** Whether characters choose it by themselves. Default true. */
  autonomous?: boolean;
  /** Not offered in the menu: second stages. */
  hidden?: boolean;
  /** Only chosen unprompted between these hours, e.g. [18, 24]. */
  hours?: [number, number];
  /** Only chosen unprompted while these needs are below these values: nobody showers when clean. */
  when?: Partial<Record<Need, number>>;
  /** This is sleep: the character is asleep while doing it. */
  sleep?: boolean;
  /** Chance that a breakable object breaks, instead of the usual small one. */
  breakChance?: number;
}

/** Actions every object offers (docs/design.md section 9.3, generic verbs). */
export const LOOK: ActionDef = {
  id: 'look',
  label: 'Stare at {name}',
  doing: 'staring at {name}',
  icon: '👀',
  minutes: 2,
  effects: { fun: 1 },
  pose: 'stand',
  autonomous: false,
};

export const KICK: ActionDef = {
  id: 'kick',
  label: 'Kick {name}',
  doing: 'kicking {name}',
  icon: '🦶',
  minutes: 1,
  effects: { fun: 2 },
  autonomous: false,
  breakChance: 0.25,
};

export const CLEAN: ActionDef = {
  id: 'clean',
  label: 'Clean {name}',
  doing: 'cleaning {name}',
  icon: '🧽',
  minutes: 10,
  effects: { fun: -3, hygiene: -2 },
};

export const REPAIR: ActionDef = {
  id: 'repair',
  label: 'Repair {name}',
  doing: 'repairing {name}',
  icon: '🔧',
  minutes: 30,
  effects: { fun: -2, energy: -2 },
};

/** Falling asleep on the spot when Energy runs out. Not tied to any object. */
export const COLLAPSE: ActionDef = {
  id: 'collapse',
  label: 'Sleep on the floor',
  doing: 'asleep on the floor',
  icon: '💤',
  minutes: 180,
  effects: { energy: 35 },
  pose: 'lie',
  sleep: true,
  autonomous: false,
  moodlet: { id: 'floor', label: 'woke up on the floor', value: -10, hours: 6 },
};

/** Dirt at which an object counts as dirty, and at which cleaning it is offered. */
export const DIRTY = 60;
export const WORTH_CLEANING = 20;
/** Chance per use that a breakable object breaks. */
export const WEAR_BREAK_CHANCE = 0.012;

/** What can still be done to a broken object. */
export function worksWhenBroken(action: ActionDef): boolean {
  return action === REPAIR || action === CLEAN || action === LOOK || action === KICK;
}

/** All actions, by object type. Checked when built. */
export class ActionCatalog {
  private readonly byType = new Map<string, readonly ActionDef[]>();
  private readonly types = new Map<string, ObjectTypeDef>();

  constructor(objectTypes: readonly ObjectTypeDef[], adverts: Readonly<Record<string, readonly ActionDef[]>>) {
    for (const type of objectTypes) this.types.set(type.id, type);
    for (const [typeId, actions] of Object.entries(adverts)) {
      if (!this.types.has(typeId)) throw new Error(`Actions: unknown object type "${typeId}"`);
      const ids = new Set<string>();
      for (const action of actions) {
        const what = `Actions: ${typeId}.${action.id}`;
        if (ids.has(action.id) || GENERIC.has(action.id)) throw new Error(`${what}: the id is used twice`);
        ids.add(action.id);
        if (!(action.minutes > 0)) throw new Error(`${what}: needs a duration`);
        for (const need of Object.keys(action.effects)) {
          if (!(NEEDS as readonly string[]).includes(need)) throw new Error(`${what}: unknown need "${need}"`);
        }
        if (action.until && !((action.effects[action.until] ?? 0) > 0)) {
          throw new Error(`${what}: "until" needs a positive effect on ${action.until}`);
        }
        for (const seat of action.seat ?? []) {
          if (!this.types.has(seat)) throw new Error(`${what}: unknown seat type "${seat}"`);
        }
        for (const other of [...(action.dirties ?? []).map((d) => d.type), ...(action.cleans ?? [])]) {
          if (!this.types.has(other)) throw new Error(`${what}: unknown object type "${other}"`);
        }
      }
      this.byType.set(typeId, actions);
    }
    // Second stages must exist.
    for (const [typeId, actions] of this.byType) {
      for (const action of actions) {
        if (!action.then) continue;
        const next = this.byType.get(action.then.type)?.find((a) => a.id === action.then!.action);
        if (!next) throw new Error(`Actions: ${typeId}.${action.id}: the next stage ${action.then.type}.${action.then.action} does not exist`);
      }
    }
  }

  /** The object's own actions. */
  own(typeId: string): readonly ActionDef[] {
    return this.byType.get(typeId) ?? NONE;
  }

  /** Finds an action of an object by id, including the ones every object has. */
  find(typeId: string, actionId: string): ActionDef | null {
    return this.own(typeId).find((a) => a.id === actionId) ?? GENERIC.get(actionId) ?? null;
  }

  /** Whether objects of this type get dirty with use. */
  getsDirty(typeId: string): boolean {
    return this.dirtyTypes().has(typeId);
  }

  /** What the command menu offers for an object, with why not where it cannot be done. */
  menu(object: WorldObject): { action: ActionDef; blocked: string | null }[] {
    const items: { action: ActionDef; blocked: string | null }[] = [];
    if (object.broken) items.push({ action: REPAIR, blocked: null });
    for (const action of this.own(object.type.id)) {
      if (action.hidden) continue;
      items.push({ action, blocked: object.broken ? 'broken' : null });
    }
    if (object.dirt >= WORTH_CLEANING) items.push({ action: CLEAN, blocked: null });
    items.push({ action: LOOK, blocked: null }, { action: KICK, blocked: null });
    return items;
  }

  private dirtyCache: Set<string> | null = null;
  private dirtyTypes(): Set<string> {
    if (!this.dirtyCache) {
      this.dirtyCache = new Set();
      for (const [typeId, actions] of this.byType) {
        for (const action of actions) {
          if (action.dirt) this.dirtyCache.add(typeId);
          for (const d of action.dirties ?? []) this.dirtyCache.add(d.type);
        }
      }
    }
    return this.dirtyCache;
  }
}

const NONE: readonly ActionDef[] = [];
const GENERIC = new Map<string, ActionDef>([LOOK, KICK, CLEAN, REPAIR, COLLAPSE].map((a) => [a.id, a]));
