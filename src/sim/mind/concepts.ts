import type { ActionCatalog, ActionDef } from '../agent/actions.ts';
import type { Character } from '../agent/character.ts';
import { appeal, chainEffects, suits } from '../agent/decide.ts';
import { NEEDS, NEED_INFO, type Need } from '../agent/needs.ts';
import { fill, lowerFirst, the } from '../core/text.ts';
import type { Sim } from '../sim.ts';
import type { ObjectTypeDef, WorldObject } from '../world/types.ts';
import type { World } from '../world/world.ts';
import { foodSource, thinksBroken, thinksEmpty, thinksHas } from './mind.ts';
import { objectRef, person, roomRef, thing, type Clause } from './thought.ts';

/**
 * Concepts: shared common sense, the same for everyone (docs/design.md
 * section 7). The table is not written by hand: it is read off the data that
 * already says what the house holds and what can be done with it, so the two
 * cannot drift apart.
 *
 *   fridge —is-in→ kitchen      fridge.snack —fixes→ hunger
 *   fridge —holds→ food         fridge —allows→ fridge.snack
 */
export type ConceptKind = 'object' | 'room' | 'food' | 'activity' | 'need';

export interface Concept {
  id: string;
  kind: ConceptKind;
  /** The plain word for it, until the lexicon of step 5. */
  word: string;
}

export type LinkKind = 'is-in' | 'holds' | 'allows' | 'fixes' | 'needs' | 'makes';

export interface Link {
  from: string;
  relation: LinkKind;
  to: string;
}

/** An activity is an action at a type of object: "fridge.snack". */
export function activityId(typeId: string, actionId: string): string {
  return `${typeId}.${actionId}`;
}

export function roomConcept(roomId: string): string {
  return `room:${roomId}`;
}

export class Concepts {
  readonly all = new Map<string, Concept>();
  readonly links: Link[] = [];

  constructor(world: World, catalog: ActionCatalog, objectTypes: readonly ObjectTypeDef[]) {
    for (const need of NEEDS) this.add(need, 'need', NEED_INFO[need].label.toLowerCase());
    // Rooms and foods get a prefix: the toilet is a room and a thing, and so is the bin and what is eaten out of it.
    for (const room of world.rooms) this.add(roomConcept(room.id), 'room', room.name.toLowerCase());
    this.add('food', 'food', 'food');
    for (const type of objectTypes) {
      const word = type.name.toLowerCase();
      this.add(type.id, 'object', word);
      if (type.stock) this.link(type.id, 'holds', 'food');
      for (const action of catalog.own(type.id)) {
        const id = activityId(type.id, action.id);
        this.add(id, 'activity', fill(action.doing, type.name));
        this.link(type.id, 'allows', id);
        const effects = chainEffects(catalog, action);
        for (const need of NEEDS) if ((effects[need] ?? 0) > 0) this.link(id, 'fixes', need);
        if (action.takes) this.link(id, 'needs', 'food');
        if (action.food) {
          const food = `food:${action.food}`;
          if (!this.all.has(food)) this.add(food, 'food', action.food);
          this.link(id, 'makes', food);
        }
      }
    }
    for (const object of world.objects) {
      const room = world.roomOf(object);
      if (room && !this.has(object.type.id, 'is-in', roomConcept(room.id))) this.link(object.type.id, 'is-in', roomConcept(room.id));
    }
  }

  /** Where the links of one kind lead from a concept. */
  from(id: string, relation: LinkKind): string[] {
    return this.links.filter((l) => l.from === id && l.relation === relation).map((l) => l.to);
  }

  /** What leads to a concept by links of one kind. */
  to(relation: LinkKind, id: string): string[] {
    return this.links.filter((l) => l.to === id && l.relation === relation).map((l) => l.from);
  }

  has(from: string, relation: LinkKind, to: string): boolean {
    return this.links.some((l) => l.from === from && l.relation === relation && l.to === to);
  }

  word(id: string): string {
    return this.all.get(id)?.word ?? id;
  }

  private add(id: string, kind: ConceptKind, word: string): void {
    if (this.all.has(id)) throw new Error(`Concepts: "${id}" is there twice`);
    this.all.set(id, { id, kind, word });
  }

  private link(from: string, relation: LinkKind, to: string): void {
    this.links.push({ from, relation, to });
  }
}

/** How much an activity must help a need to count as a way of dealing with it. */
const REAL_HELP = 20;

export interface Reasoning {
  need: Need;
  /** The way they would go about it, or null if they can think of none. */
  object: WorldObject | null;
  action: ActionDef | null;
  /** The chain as thoughts: the need, what fixes it, what that takes, where that is. */
  chain: Clause[];
  /** The same in plain words, until speech can say it. */
  text: string;
  /** The ways they thought of and dropped, with why: "the fridge is empty". */
  ruledOut: string[];
  /** The same as thoughts, so that they can be said: the real cause of a complaint. */
  blocked: Clause[];
}

/**
 * A short chain over concepts and beliefs (section 7): "I am hungry → eating
 * fixes Hunger → the fridge holds food → the fridge is in the kitchen". What
 * the character believes to be broken or empty is ruled out, and the chain
 * finds another way. It explains a decision; the deciding itself weighs every
 * option with the same beliefs.
 */
export function reason(sim: Sim, c: Character, need: Need, who: Character = c): Reasoning {
  const { world, catalog, concepts, tick } = sim;
  const ruledOut: string[] = [];
  const blocked: Clause[] = [];
  let best: { object: WorldObject; action: ActionDef; score: number } | null = null;
  for (const activity of concepts.to('fixes', need)) {
    for (const typeId of concepts.to('allows', activity)) {
      const action = catalog.find(typeId, activity.slice(typeId.length + 1));
      if (!action || (chainEffects(catalog, action)[need] ?? 0) < REAL_HELP) continue;
      for (const object of world.objects) {
        if (object.type.id !== typeId) continue;
        const name = the(object.type.name);
        // Advice is for the one advised: nothing they are too young for, and nobody else's bed.
        if (who !== c && !suits(sim, who, object, action)) continue;
        // What nobody has told them is there, they do not think of.
        if (action.item && !thinksHas(c, object, action.item, tick)) continue;
        if (thinksBroken(c, object, tick)) {
          if (add(ruledOut, `${name} is broken`)) blocked.push({ subject: objectRef(object.type.id, object.index), verb: 'be', object: thing('broken') });
          continue;
        }
        const source = foodSource(sim, object, action);
        if (source && thinksEmpty(c, source, tick)) {
          if (add(ruledOut, `${the(source.type.name)} is empty`)) blocked.push({ subject: objectRef(source.type.id, source.index), verb: 'be', object: thing('empty') });
          continue;
        }
        // What they would not think of just now (too early, not pressing enough) still counts as a way, only a poor one.
        const score = appeal(sim, who, object, action)?.score ?? -1;
        if (!best || score > best.score) best = { object, action, score };
      }
    }
  }

  const low = NEED_INFO[need].low;
  const chain: Clause[] = [{ subject: person(c.id), verb: 'feel', object: thing(need), amount: c.needs[need] }];
  if (!best) return { need, object: null, action: null, chain, text: `${low} → no idea what to do about it`, ruledOut, blocked };

  const { object, action } = best;
  const self = objectRef(object.type.id, object.index);
  const activity = activityId(object.type.id, action.id);
  const parts = [low, `${concepts.word(activity)} fixes ${concepts.word(need)}`];
  chain.push({ subject: thing(activity), verb: 'fix', object: thing(need) });
  const source = foodSource(sim, object, action);
  if (source) {
    chain.push({ subject: objectRef(source.type.id, source.index), verb: 'hold', object: thing('food') });
    parts.push(`${the(source.type.name)} holds food`);
  }
  const room = world.roomOf(object);
  if (room) {
    chain.push({ subject: self, verb: 'be-in', object: roomRef(room.id) });
    parts.push(`${the(object.type.name)} is in ${the(lowerFirst(room.name))}`);
  }
  return { need, object, action, chain, text: parts.join(' → '), ruledOut, blocked };
}

/** Adds an item once. Returns whether it was new. */
function add(list: string[], item: string): boolean {
  if (list.includes(item)) return false;
  list.push(item);
  return true;
}
