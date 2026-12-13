import type { ObjectTypeDef, WorldObject } from '../world/types.ts';
import { NEEDS, type Need } from './needs.ts';

export type PoseKind = 'stand' | 'use' | 'sit' | 'lie';
/** Life stages (docs/design.md section 4.9). */
export type Stage = 'child' | 'teen' | 'adult';
/** What can go wrong while doing something (section 3, mishaps). */
export type MishapKind = 'burn' | 'drop' | 'shock' | 'flood';
/** Kinds of activity that people like or dislike company for (section 4.9). */
export type ActivityGroup = 'meal' | 'screen' | 'sleep' | 'hobby';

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
  /** The hobby this belongs to: its Fun is multiplied by the character's affinity (section 4.4). */
  hobby?: string;
  /** The kind of activity, for company preferences. */
  group?: ActivityGroup;
  /** What is eaten: for tastes, and for what it does to the stomach. */
  food?: string;
  /** A drink that goes to the head. */
  alcohol?: boolean;
  /** What can go wrong. */
  mishap?: MishapKind;
  /** What they do instead when they believe nobody is watching (section 3). */
  alone?: { doing: string; icon: string };
  /** Only these life stages choose it unprompted. */
  stages?: Stage[];
  /** Physical: a pleasure for the active, a bore for couch potatoes. */
  active?: boolean;
  /** Done on the move, round the room with this id (jogging round the garden). */
  roam?: string;
  /** Portions of food it takes out of a store: the object itself, or the nearest of that type. */
  takes?: { from: string; amount: number };
  /** It uses up one of these kept in the object: only thought of by someone who believes there is one. */
  item?: string;
  /** What is left over, and in which type of object it is put away: the rest of the cake goes into the fridge. */
  leaves?: { type: string; item: string; amount: number };
  /** A duty it gets done: homework. Chosen by Willpower, not for the fun of it (section 5). */
  duty?: 'homework';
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

/** Lying down to sleep where nobody sleeps: the Voice's "Sleep in the bathtub" (section 9.3). */
export const DOZE: ActionDef = {
  id: 'doze',
  label: 'Sleep in {name}',
  doing: 'asleep in {name}',
  icon: '💤',
  minutes: 90,
  effects: { energy: 20 },
  pose: 'lie',
  on: true,
  sleep: true,
  autonomous: false,
  moodlet: { id: 'stiff', label: 'slept somewhere hard', value: -4, hours: 3 },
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

/** A meltdown spent shut away (docs/design.md section 4.7). Lasts as long as the meltdown does. */
export const SULK: ActionDef = {
  id: 'sulk',
  label: 'Sulk on {name}',
  doing: 'shut away, wanting to be left alone',
  icon: '😤',
  minutes: 180,
  effects: {},
  pose: 'sit',
  on: true,
  autonomous: false,
  hidden: true,
};

export const CRY: ActionDef = {
  id: 'cry',
  label: 'Cry on {name}',
  doing: 'in tears on {name}',
  icon: '😭',
  minutes: 180,
  effects: {},
  pose: 'sit',
  on: true,
  autonomous: false,
  hidden: true,
};

/** Running wild: leaving a mess behind. */
export const MESS: ActionDef = {
  id: 'mess',
  label: 'Make a mess of {name}',
  doing: 'making a mess of {name}',
  icon: '🌪️',
  minutes: 2,
  effects: { fun: 3 },
  dirt: 70,
  autonomous: false,
  hidden: true,
};

/** Going to a store of food for what an action elsewhere needs, when it turns out there is none. */
export const FETCH: ActionDef = {
  id: 'fetch',
  label: 'Get food from {name}',
  doing: 'looking for food in {name}',
  icon: '🧺',
  minutes: 1,
  effects: {},
  autonomous: false,
  hidden: true,
};

/** Being sick on the spot. Not tied to any object. */
export const RETCH: ActionDef = {
  id: 'retch',
  label: 'Be sick',
  doing: 'being sick',
  icon: '🤢',
  minutes: 2,
  effects: { hunger: -12, hygiene: -10 },
  pose: 'use',
  autonomous: false,
};

/** Things done on the spot, with no object. */
export const SPOT_ACTIONS: ReadonlyMap<string, ActionDef> = new Map([COLLAPSE, RETCH].map((a) => [a.id, a]));

// --- Things done to a person, without words (section 4.8). `{name}` is the person.
export const CHAT: ActionDef = { id: 'chat', label: 'Chat with {name}', doing: 'chatting with {name}', icon: '💬', minutes: 12, effects: { social: 32, fun: 6 } };
export const HUG: ActionDef = { id: 'hug', label: 'Hug {name}', doing: 'hugging {name}', icon: '🤗', minutes: 1, effects: { social: 12 } };
export const ROW: ActionDef = { id: 'row', label: 'Pick a quarrel with {name}', doing: 'having a row with {name}', icon: '💢', minutes: 5, effects: { social: 4, fun: -4 } };
export const PRANK: ActionDef = { id: 'prank', label: 'Play a prank on {name}', doing: 'playing a prank on {name}', icon: '😈', minutes: 3, effects: { fun: 24 } };
export const COMFORT: ActionDef = { id: 'comfort', label: 'Comfort {name}', doing: 'comforting {name}', icon: '🫂', minutes: 6, effects: { social: 10 } };
/** Making up for a wrong. Wordless for now, like the others. */
export const SORRY: ActionDef = { id: 'sorry', label: 'Say sorry to {name}', doing: 'saying sorry to {name}', icon: '🙇', minutes: 2, effects: { social: 6 } };
export const SOCIAL_ACTIONS: readonly ActionDef[] = [CHAT, HUG, ROW, PRANK, COMFORT, SORRY];
export function socialAction(id: string): ActionDef | null {
  return SOCIAL_ACTIONS.find((a) => a.id === id) ?? null;
}

/** Dirt at which an object counts as dirty, and at which cleaning it is offered. */
export const DIRTY = 60;
export const WORTH_CLEANING = 20;
/** Chance per use that a breakable object breaks. */
export const WEAR_BREAK_CHANCE = 0.007;

/** What can still be done to a broken object. */
export function worksWhenBroken(action: ActionDef): boolean {
  return action === REPAIR || action === CLEAN || action === LOOK || action === KICK || action === MESS || action === FETCH;
}

/** All actions, by object type. Checked when built. */
export class ActionCatalog {
  private readonly byType = new Map<string, readonly ActionDef[]>();
  private readonly types = new Map<string, ObjectTypeDef>();

  constructor(objectTypes: readonly ObjectTypeDef[], adverts: Readonly<Record<string, readonly ActionDef[]>>) {
    for (const type of objectTypes) this.types.set(type.id, type);
    for (const [typeId, actions] of Object.entries(adverts)) {
      const type = this.types.get(typeId);
      if (!type) throw new Error(`Actions: unknown object type "${typeId}"`);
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
        if (action.takes && !this.types.get(action.takes.from)?.stock) throw new Error(`${what}: "${action.takes.from}" holds no food`);
        if (action.item && !type.stock) throw new Error(`${what}: "${typeId}" keeps nothing`);
        if (action.leaves && !this.types.get(action.leaves.type)?.stock) throw new Error(`${what}: "${action.leaves.type}" keeps nothing`);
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

  /** The things that may be kept in an object of this type besides its everyday stock: "cake". */
  itemsOf(typeId: string): string[] {
    const items: string[] = [];
    for (const action of this.own(typeId)) if (action.item && !items.includes(action.item)) items.push(action.item);
    return items;
  }

  /** What the command menu offers for an object, with why not where it cannot be done. */
  menu(object: WorldObject): { action: ActionDef; blocked: string | null }[] {
    const items: { action: ActionDef; blocked: string | null }[] = [];
    if (object.broken) items.push({ action: REPAIR, blocked: null });
    for (const action of this.own(object.type.id)) {
      if (action.hidden) continue;
      // What is not there cannot be had: no cake, no slice of cake.
      if (action.item && (object.items[action.item] ?? 0) < 1) continue;
      items.push({ action, blocked: object.broken ? 'broken' : null });
    }
    if (object.dirt >= WORTH_CLEANING) items.push({ action: CLEAN, blocked: null });
    // Somewhere to lie that is no bed: only the Voice would think of it.
    const own = this.own(object.type.id);
    if (own.some((a) => a.on && a.pose === 'lie') && !own.some((a) => a.sleep)) items.push({ action: DOZE, blocked: null });
    items.push({ action: LOOK, blocked: null }, { action: KICK, blocked: null });
    // What has been put out of sight cannot be used for anything.
    if (object.hidden) for (const item of items) item.blocked = 'gone';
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
const GENERIC = new Map<string, ActionDef>([LOOK, KICK, CLEAN, REPAIR, DOZE, SULK, CRY, MESS, FETCH].map((a) => [a.id, a]));
