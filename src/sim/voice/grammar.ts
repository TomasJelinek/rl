import { CLEAN, DOZE, KICK, LOOK, REPAIR, SOCIAL_ACTIONS, type ActionDef } from '../agent/actions.ts';
import type { Character } from '../agent/character.ts';
import { forReward, isFree, suits } from '../agent/decide.ts';
import { lowerFirst, the } from '../core/text.ts';
import { deedText } from '../mind/secrets.ts';
import type { Sim } from '../sim.ts';
import { itemName, type Item } from '../things/items.ts';
import type { WorldObject } from '../world/types.ts';

/**
 * The grammar of the Voice bar (docs/design.md section 9.2): guided typing.
 * A sentence is a row of chips; at every point the grammar says which chips
 * can come next, so nothing can be said that the characters do not
 * understand. The same forms give the suggestions and the meaning: there is
 * no second parser to fall out of step with the first.
 */

/** One chip of a sentence: a word or set phrase, or something in the world. */
export type VoiceToken =
  | { t: 'w'; text: string }
  | { t: 'person'; id: number }
  | { t: 'object'; index: number }
  | { t: 'room'; id: string }
  | { t: 'item'; id: string }
  /** A belonging: a key, a wallet (section 10.2). */
  | { t: 'thing'; id: number };

export type SentenceKind = 'command' | 'tell' | 'ask' | 'promise';

/** Something the Voice states: a fact about a thing, or who did a deed. */
export type Statement =
  | { what: 'fact'; object: number; relation: 'works' | 'holds' | 'has'; value: boolean; item?: string }
  | { what: 'deed'; deed: number; culprit: number };

export type Question =
  | { what: 'who'; deed: number }
  | { what: 'how' }
  | { what: 'wrong' }
  | { what: 'want' }
  | { what: 'doing' }
  | { what: 'fear' }
  | { what: 'hiding' }
  | { what: 'think'; of: number }
  | { what: 'where'; who: number }
  | { what: 'where-thing'; item: number }
  | { what: 'homework' };

/** What a finished sentence means. */
export type Meaning =
  | { kind: 'do'; object: number; action: string }
  | { kind: 'do-to'; target: number; action: string }
  | { kind: 'go'; object?: number; room?: string; person?: number }
  | { kind: 'mock'; target: number }
  /** Orders about belongings (section 10.2): hand one over, put one away, go and get one. */
  | { kind: 'give'; item: number; to: number }
  | { kind: 'put'; item: number; object: number }
  | { kind: 'fetch'; item: number; take: boolean }
  /** Where a belonging is, true or not: in a store, or in someone's pocket. */
  | { kind: 'tell-place'; item: number; object?: number; person?: number }
  | { kind: 'pass-on'; to: number; statement: Statement }
  | { kind: 'tell'; statement: Statement }
  | { kind: 'ask'; question: Question }
  | { kind: 'promise'; object: number; action: string; reward: string };

type Slot =
  | { s: 'w'; text: string }
  | { s: 'person'; ok?: (c: Character) => boolean }
  | { s: 'object'; ok: (o: WorldObject) => boolean }
  | { s: 'room' }
  | { s: 'item'; ids: readonly string[] }
  | { s: 'thing'; ok: (item: Item) => boolean };

interface Form {
  kind: SentenceKind;
  slots: Slot[];
  mean: (tokens: readonly VoiceToken[]) => Meaning | null;
}

/** One thing that can come next: usually one chip, sometimes a few at once ("Take a bath" for someone who typed "bath"). */
export interface Suggestion {
  tokens: VoiceToken[];
  label: string;
  icon: string;
  kind: SentenceKind;
  /** Taking it gives a whole sentence. */
  ends: boolean;
}

const KIND_ICON: Record<SentenceKind, string> = { command: '👉', tell: '💬', ask: '❓', promise: '🤞' };
const ITEM_ICON: Record<string, string> = { cake: '🍰' };
/** Other words for the same thing (section 9.2): typing "refrigerator" offers "fridge". */
const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  fridge: ['refrigerator', 'icebox'],
  tv: ['television', 'telly'],
  sofa: ['couch', 'settee'],
  toilet: ['loo', 'lavatory', 'wc'],
  bathtub: ['tub', 'bath'],
  bin: ['trash', 'rubbish', 'garbage'],
  stove: ['cooker', 'hob'],
  'game console': ['console', 'playstation', 'games'],
  'desk with computer': ['pc', 'laptop'],
  wardrobe: ['closet'],
  repair: ['fix', 'mend'],
  'stare at': ['look', 'watch'],
  hug: ['cuddle', 'embrace'],
  'pick a quarrel with': ['argue', 'fight', 'row'],
  'say sorry to': ['apologise', 'apologize'],
  'make fun of': ['tease', 'mock', 'joke'],
  'chat with': ['talk'],
  'sleep in': ['lie', 'nap'],
  'a snack': ['eat', 'food'],
  'a shower': ['wash'],
  pee: ['wee', 'toilet'],
  'is broken': ['bust', 'smashed', 'kaput'],
  works: ['fine', 'mended', 'fixed'],
  mom: ['mum', 'mother'],
  dad: ['father'],
};

const w = (text: string): Slot => ({ s: 'w', text });
const word = (text: string): VoiceToken => ({ t: 'w', text });

/** A label as chips: the verb, and the rest of it. "Take a bath" is "Take" and "a bath". */
function chips(label: string): Slot[] {
  const text = label.replace('{name}', '').trim();
  const space = text.indexOf(' ');
  return space < 0 ? [w(text)] : [w(text.slice(0, space)), w(text.slice(space + 1))];
}

/** The same chips in the middle of a sentence: "If you take a bath". */
function inside(slots: Slot[]): Slot[] {
  const first = slots[0];
  return first && first.s === 'w' ? [w(lowerFirst(first.text)), ...slots.slice(1)] : slots;
}

function distance(c: Character, object: WorldObject): number {
  return Math.abs(object.x - c.x) + Math.abs(object.y - c.y) + Math.abs(object.level - c.level) * 100;
}

/** Whether there is anything about this type that can be lain down in without its being a bed: the bathtub. */
export function canDoze(sim: Sim, typeId: string): boolean {
  const own = sim.catalog.own(typeId);
  return own.some((a) => a.on && a.pose === 'lie') && !own.some((a) => a.sleep);
}

interface Offer {
  type: string;
  action: ActionDef;
}

/** The object an order without one is about: their own, a free one, the nearest. */
function bestObject(sim: Sim, c: Character, offers: readonly Offer[]): { object: WorldObject; action: ActionDef } | null {
  let best: { object: WorldObject; action: ActionDef; score: number } | null = null;
  for (const object of sim.world.objects) {
    const offer = offers.find((o) => o.type === object.type.id);
    if (!offer || object.hidden) continue;
    let score = distance(c, object);
    if (!suits(sim, c, object, offer.action)) score += 1000;
    if (!isFree(object, c.id)) score += 300;
    if (object.broken) score += 300;
    if (!best || score < best.score) best = { object, action: offer.action, score };
  }
  return best;
}

/** Everything an object can be ordered to be used for, by its label: "Take a nap" is offered by sofas and beds alike. */
function labelled(sim: Sim): Map<string, Offer[]> {
  const present = new Set(sim.world.objects.map((o) => o.type.id));
  const byLabel = new Map<string, Offer[]>();
  for (const type of sim.objectTypes) {
    if (!present.has(type.id)) continue;
    for (const action of sim.catalog.own(type.id)) {
      if (action.hidden || action.label.includes('{name}')) continue;
      const list = byLabel.get(action.label) ?? [];
      list.push({ type: type.id, action });
      byLabel.set(action.label, list);
    }
  }
  return byLabel;
}

function objectAt(tokens: readonly VoiceToken[], at: number): number {
  const token = tokens[at];
  return token && token.t === 'object' ? token.index : -1;
}

function personAt(tokens: readonly VoiceToken[], at: number): number {
  const token = tokens[at];
  return token && token.t === 'person' ? token.id : -1;
}

function thingAt(tokens: readonly VoiceToken[], at: number): number {
  const token = tokens[at];
  return token && token.t === 'thing' ? token.id : -1;
}

/** Whether a belonging is spoken of as more than one: "Where are Tom's sweets?" */
function many(item: Item): boolean {
  return item.kind === 'sweets';
}

/** What can be stated: the forms of a Tell, also used after "Tell Ema that". */
function statements(sim: Sim): { slots: Slot[]; mean: (tokens: readonly VoiceToken[], from: number) => Statement | null }[] {
  const forms: { slots: Slot[]; mean: (tokens: readonly VoiceToken[], from: number) => Statement | null }[] = [];
  const breakable = (o: WorldObject): boolean => o.type.breakable === true && !o.hidden;
  const store = (o: WorldObject): boolean => o.type.stock !== undefined;
  const fact = (relation: 'works' | 'holds', value: boolean) => (tokens: readonly VoiceToken[], from: number): Statement | null => {
    const object = objectAt(tokens, from);
    return object < 0 ? null : { what: 'fact', object, relation, value };
  };
  forms.push({ slots: [{ s: 'object', ok: breakable }, w('is broken')], mean: fact('works', false) });
  forms.push({ slots: [{ s: 'object', ok: breakable }, w('works')], mean: fact('works', true) });
  forms.push({ slots: [{ s: 'object', ok: store }, w('is empty')], mean: fact('holds', false) });
  forms.push({ slots: [{ s: 'object', ok: store }, w('is full')], mean: fact('holds', true) });
  const kept = new Set<string>();
  for (const type of sim.objectTypes) if (type.stock) for (const item of sim.catalog.itemsOf(type.id)) kept.add(item);
  if (kept.size > 0) {
    const ids = [...kept];
    const keeps = (o: WorldObject): boolean => store(o) && sim.catalog.itemsOf(o.type.id).length > 0;
    for (const yes of [true, false]) {
      forms.push({
        slots: [w(yes ? 'There is' : 'There is no'), { s: 'item', ids }, w('in'), { s: 'object', ok: keeps }],
        mean: (tokens, from) => {
          const item = tokens[from + 1];
          const object = objectAt(tokens, from + 3);
          if (!item || item.t !== 'item' || object < 0 || !sim.catalog.itemsOf(sim.world.objects[object]!.type.id).includes(item.id)) return null;
          return { what: 'fact', object, relation: 'has', value: yes, item: item.id };
        },
      });
    }
  }
  // Who did it: one form for each thing that was done, the latest of its kind.
  const seen = new Set<string>();
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    const text = deedText(sim, deed);
    if (seen.has(text)) continue;
    seen.add(text);
    forms.push({
      slots: [{ s: 'person' }, w(text)],
      mean: (tokens, from) => {
        const culprit = personAt(tokens, from);
        return culprit < 0 ? null : { what: 'deed', deed: deed.id, culprit };
      },
    });
  }
  return forms;
}

/** Every sentence that can be said to this listener just now. */
function formsFor(sim: Sim, listener: Character): Form[] {
  const forms: Form[] = [];
  // Nobody is sent to somebody who is out.
  const others = (c: Character): boolean => c.id !== listener.id && !c.away;
  const there = (o: WorldObject): boolean => !o.hidden;
  const command = (slots: Slot[], mean: Form['mean']): void => void forms.push({ kind: 'command', slots, mean });

  // --- Commands: what the things in the house offer, by their own words.
  const byLabel = labelled(sim);
  type Order = { slots: Slot[]; mean: (tokens: readonly VoiceToken[], from: number) => { object: number; action: string } | null };
  const orders: Order[] = [];
  // What a promise can be for: only what a reward could move them to (section 9.6).
  const rewarded: Order[] = [];
  const moves = (o: WorldObject, action: ActionDef): boolean => there(o) && forReward(sim, listener, o, action);
  for (const [label, offers] of byLabel) {
    const slots = chips(label);
    const types = new Set(offers.map((o) => o.type));
    const nearest = (among: readonly Offer[]) => (): { object: number; action: string } | null => {
      const best = bestObject(sim, listener, among);
      return best ? { object: best.object.index, action: best.action.id } : null;
    };
    orders.push({ slots, mean: nearest(offers) });
    const paid = offers.filter((offer) => sim.world.objects.some((o) => o.type.id === offer.type && moves(o, offer.action)));
    if (paid.length > 0) rewarded.push({ slots, mean: nearest(paid) });
    // And at one in particular: "Take a nap at the sofa".
    command([...slots, w('at'), { s: 'object', ok: (o) => types.has(o.type.id) && there(o) }], (tokens) => {
      const object = sim.world.objects[objectAt(tokens, slots.length + 1)];
      const offer = object ? offers.find((o) => o.type === object.type.id) : undefined;
      return object && offer ? { kind: 'do', object: object.index, action: offer.action.id } : null;
    });
  }
  // The verbs that work on almost anything (section 9.3).
  const generic: [ActionDef, (o: WorldObject) => boolean][] = [
    [KICK, there],
    [LOOK, there],
    [CLEAN, (o) => there(o) && sim.catalog.getsDirty(o.type.id)],
    [REPAIR, (o) => there(o) && o.type.breakable === true],
    [DOZE, (o) => there(o) && canDoze(sim, o.type.id)],
  ];
  for (const [action, ok] of generic) {
    const slots = chips(action.label);
    const mean: Order['mean'] = (tokens, from) => {
      const object = objectAt(tokens, from + slots.length);
      return object < 0 ? null : { object, action: action.id };
    };
    orders.push({ slots: [...slots, { s: 'object', ok }], mean });
    const pays = (o: WorldObject): boolean => ok(o) && moves(o, action);
    if ((action === CLEAN || action === REPAIR) && sim.world.objects.some(pays)) rewarded.push({ slots: [...slots, { s: 'object', ok: pays }], mean });
  }
  for (const order of orders) {
    command(order.slots, (tokens) => {
      const meant = order.mean(tokens, 0);
      return meant ? { kind: 'do', ...meant } : null;
    });
  }
  // What one person does to another.
  for (const action of SOCIAL_ACTIONS) {
    const slots = chips(action.label);
    command([...slots, { s: 'person', ok: others }], (tokens) => {
      const target = personAt(tokens, slots.length);
      return target < 0 ? null : { kind: 'do-to', target, action: action.id };
    });
  }
  command([w('Make'), w('fun of'), { s: 'person', ok: others }], (tokens) => {
    const target = personAt(tokens, 2);
    return target < 0 ? null : { kind: 'mock', target };
  });
  command([w('Go'), w('to'), { s: 'object', ok: there }], (tokens) => ({ kind: 'go', object: objectAt(tokens, 2) }));
  command([w('Go'), w('to'), { s: 'room' }], (tokens) => {
    const room = tokens[2];
    return room && room.t === 'room' ? { kind: 'go', room: room.id } : null;
  });
  command([w('Go'), w('to'), { s: 'person', ok: others }], (tokens) => ({ kind: 'go', person: personAt(tokens, 2) }));
  // Belongings (section 10.2): what they carry can be given or put away; what they do not, looked for or taken.
  if (sim.items.length > 0) {
    const mine = (item: Item): boolean => item.place.at === 'pocket' && item.place.who === listener.id;
    const notMine = (item: Item): boolean => !mine(item);
    const holds = (o: WorldObject): boolean => there(o) && o.type.holds === true;
    // With empty pockets there is nothing to give: the word is not offered, so no sentence can run into a dead end.
    if (sim.items.some(mine)) {
      // Nor is there anyone to give to in a house of one.
      if (sim.characters.some(others)) command([w('Give'), { s: 'thing', ok: mine }, w('to'), { s: 'person', ok: others }], (tokens) => {
        const item = thingAt(tokens, 1);
        const to = personAt(tokens, 3);
        return item < 0 || to < 0 ? null : { kind: 'give', item, to };
      });
      command([w('Put'), { s: 'thing', ok: mine }, w('in'), { s: 'object', ok: holds }], (tokens) => {
        const item = thingAt(tokens, 1);
        const object = objectAt(tokens, 3);
        return item < 0 || object < 0 ? null : { kind: 'put', item, object };
      });
    }
    if (sim.items.some(notMine)) {
      command([w('Look'), w('for'), { s: 'thing', ok: notMine }], (tokens) => {
        const item = thingAt(tokens, 2);
        return item < 0 ? null : { kind: 'fetch', item, take: false };
      });
      command([w('Take'), { s: 'thing', ok: notMine }], (tokens) => {
        const item = thingAt(tokens, 1);
        return item < 0 ? null : { kind: 'fetch', item, take: true };
      });
    }
  }
  // Passing something on: "Tell Ema that Tom broke the vase."
  const said = statements(sim);
  for (const statement of said) {
    command([w('Tell'), { s: 'person', ok: others }, w('that'), ...inside(statement.slots)], (tokens) => {
      const to = personAt(tokens, 1);
      const meant = statement.mean(tokens, 3);
      return to < 0 || !meant ? null : { kind: 'pass-on', to, statement: meant };
    });
  }

  // --- Tell.
  for (const statement of said) {
    forms.push({
      kind: 'tell',
      slots: statement.slots,
      mean: (tokens) => {
        const meant = statement.mean(tokens, 0);
        return meant ? { kind: 'tell', statement: meant } : null;
      },
    });
  }

  // Where a belonging is: "Viktor's shed key is in the sideboard", "Ema has Viktor's cabinet key".
  if (sim.items.length > 0) {
    const holds = (o: WorldObject): boolean => there(o) && o.type.holds === true;
    for (const plural of [false, true]) {
      forms.push({
        kind: 'tell',
        slots: [{ s: 'thing', ok: (item) => many(item) === plural }, w(plural ? 'are in' : 'is in'), { s: 'object', ok: holds }],
        mean: (tokens) => {
          const item = thingAt(tokens, 0);
          const object = objectAt(tokens, 2);
          return item < 0 || object < 0 ? null : { kind: 'tell-place', item, object };
        },
      });
    }
    forms.push({
      kind: 'tell',
      slots: [{ s: 'person', ok: others }, w('has'), { s: 'thing', ok: () => true }],
      mean: (tokens) => {
        const who = personAt(tokens, 0);
        const item = thingAt(tokens, 2);
        return item < 0 || who < 0 ? null : { kind: 'tell-place', item, person: who };
      },
    });
  }

  // --- Ask.
  const ask = (slots: Slot[], question: (tokens: readonly VoiceToken[]) => Question | null): void => {
    forms.push({
      kind: 'ask',
      slots,
      mean: (tokens) => {
        const meant = question(tokens);
        return meant ? { kind: 'ask', question: meant } : null;
      },
    });
  };
  ask([w('How'), w('are you')], () => ({ what: 'how' }));
  ask([w('What'), w('is wrong')], () => ({ what: 'wrong' }));
  ask([w('What'), w('do you want')], () => ({ what: 'want' }));
  ask([w('What'), w('are you doing')], () => ({ what: 'doing' }));
  ask([w('What'), w('are you afraid of')], () => ({ what: 'fear' }));
  ask([w('What'), w('are you hiding')], () => ({ what: 'hiding' }));
  ask([w('What'), w('do you think of'), { s: 'person', ok: others }], (tokens) => {
    const of = personAt(tokens, 2);
    return of < 0 ? null : { what: 'think', of };
  });
  ask([w('Why'), w('are you upset')], () => ({ what: 'wrong' }));
  ask([w('Where'), w('is'), { s: 'person', ok: others }], (tokens) => {
    const who = personAt(tokens, 2);
    return who < 0 ? null : { what: 'where', who };
  });
  for (const plural of [false, true]) {
    if (!sim.items.some((item) => many(item) === plural)) continue;
    ask([w('Where'), w(plural ? 'are' : 'is'), { s: 'thing', ok: (item) => many(item) === plural }], (tokens) => {
      const item = thingAt(tokens, 2);
      return item < 0 ? null : { what: 'where-thing', item };
    });
  }
  if (listener.stage !== 'adult') ask([w('Did you'), w('do your homework')], () => ({ what: 'homework' }));
  const asked = new Set<string>();
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    const text = deedText(sim, deed);
    if (asked.has(text)) continue;
    asked.add(text);
    ask([w('Who'), w(text)], () => ({ what: 'who', deed: deed.id }));
  }

  // --- Promise: "If you take a shower, there will be cake."
  const rewards = new Set<string>();
  for (const type of sim.objectTypes) if (type.stock) for (const item of sim.catalog.itemsOf(type.id)) rewards.add(item);
  if (rewards.size > 0) {
    const ids = [...rewards];
    for (const order of rewarded) {
      const slots = inside(order.slots);
      forms.push({
        kind: 'promise',
        slots: [w('If you'), ...slots, w('there will be'), { s: 'item', ids }],
        mean: (tokens) => {
          const meant = order.mean(tokens, 1);
          const reward = tokens[slots.length + 2];
          return meant && reward && reward.t === 'item' ? { kind: 'promise', ...meant, reward: reward.id } : null;
        },
      });
    }
  }
  return forms;
}

function fits(sim: Sim, slot: Slot, token: VoiceToken): boolean {
  switch (slot.s) {
    case 'w':
      return token.t === 'w' && token.text.toLowerCase() === slot.text.toLowerCase();
    case 'person': {
      const c = token.t === 'person' ? sim.characters[token.id] : undefined;
      return c !== undefined && (slot.ok?.(c) ?? true);
    }
    case 'object': {
      const object = token.t === 'object' ? sim.world.objects[token.index] : undefined;
      return object !== undefined && slot.ok(object);
    }
    case 'room':
      return token.t === 'room' && sim.world.rooms.some((r) => r.id === token.id);
    case 'item':
      return token.t === 'item' && slot.ids.includes(token.id);
    case 'thing': {
      const item = token.t === 'thing' ? sim.items[token.id] : undefined;
      return item !== undefined && slot.ok(item);
    }
  }
}

function starts(sim: Sim, form: Form, tokens: readonly VoiceToken[]): boolean {
  if (tokens.length > form.slots.length) return false;
  for (let i = 0; i < tokens.length; i++) if (!fits(sim, form.slots[i]!, tokens[i]!)) return false;
  return true;
}

/** What a finished sentence means, or null if it is not a whole sentence. */
export function understand(sim: Sim, listener: Character, tokens: readonly VoiceToken[]): Meaning | null {
  if (tokens.length === 0) return null;
  for (const form of formsFor(sim, listener)) {
    if (form.slots.length !== tokens.length || !starts(sim, form, tokens)) continue;
    const meaning = form.mean(tokens);
    if (meaning) return meaning;
  }
  return null;
}

/** The kind of sentence begun, once its first chips settle it. */
export function kindOf(sim: Sim, listener: Character, tokens: readonly VoiceToken[]): SentenceKind | null {
  if (tokens.length === 0) return null;
  let kind: SentenceKind | null = null;
  for (const form of formsFor(sim, listener)) {
    if (!starts(sim, form, tokens)) continue;
    if (kind !== null && kind !== form.kind) return null;
    kind = form.kind;
  }
  return kind;
}

/** Whether this chip can come next: for a click in the world. */
export function accepts(sim: Sim, listener: Character, tokens: readonly VoiceToken[], token: VoiceToken): boolean {
  for (const form of formsFor(sim, listener)) {
    if (form.slots.length > tokens.length && starts(sim, form, tokens) && fits(sim, form.slots[tokens.length]!, token)) return true;
  }
  return false;
}

function objectIcon(sim: Sim, object: WorldObject): string {
  return sim.catalog.own(object.type.id)[0]?.icon ?? '▫️';
}

/** A chip as it reads on the bar. */
export function chipText(sim: Sim, token: VoiceToken): string {
  switch (token.t) {
    case 'w':
      return token.text;
    case 'person':
      return sim.characters[token.id]?.name ?? 'someone';
    case 'object': {
      const object = sim.world.objects[token.index];
      return object ? the(object.type.name) : 'something';
    }
    case 'room': {
      const room = sim.world.rooms.find((r) => r.id === token.id);
      return room ? the(lowerFirst(room.name)) : 'somewhere';
    }
    case 'item':
      return token.id;
    case 'thing': {
      const item = sim.items[token.id];
      return item ? itemName(sim, item) : 'something';
    }
  }
}

export function chipIcon(sim: Sim, token: VoiceToken): string {
  switch (token.t) {
    case 'w':
      return '';
    case 'person':
      return '🧑';
    case 'object': {
      const object = sim.world.objects[token.index];
      return object ? objectIcon(sim, object) : '▫️';
    }
    case 'room':
      return '🚪';
    case 'item':
      return ITEM_ICON[token.id] ?? '🎁';
    case 'thing':
      return sim.items[token.id]?.icon ?? '▫️';
  }
}

/** The sentence as it is written out: "If you take a shower, there will be cake." */
export function sentence(sim: Sim, tokens: readonly VoiceToken[], kind: SentenceKind | null = null): string {
  let text = '';
  tokens.forEach((token, i) => {
    let part = chipText(sim, token);
    const before = tokens[i - 1];
    // "There is a cake", but "There is no cake" and "there will be cake".
    if (token.t === 'item' && before?.t === 'w' && before.text.toLowerCase() === 'there is') part = `a ${part}`;
    if (token.t === 'w' && part === 'there will be' && i > 0) text += ',';
    text += (i > 0 ? ' ' : '') + part;
  });
  if (text === '') return '';
  return text.charAt(0).toUpperCase() + text.slice(1) + (kind === 'ask' ? '?' : '.');
}

function sameToken(a: VoiceToken, b: VoiceToken): boolean {
  if (a.t === 'w' && b.t === 'w') return a.text.toLowerCase() === b.text.toLowerCase();
  if (a.t === 'person' && b.t === 'person') return a.id === b.id;
  if (a.t === 'object' && b.t === 'object') return a.index === b.index;
  if (a.t === 'room' && b.t === 'room') return a.id === b.id;
  if (a.t === 'item' && b.t === 'item') return a.id === b.id;
  if (a.t === 'thing' && b.t === 'thing') return a.id === b.id;
  return false;
}

/** Whether what was typed could be the start of this: of any word in it, or of another word for it. */
function typedFits(label: string, typed: string): number {
  const text = label.toLowerCase();
  if (typed === '') return 1;
  // "th" is the start of "There is" before it is the start of "the fridge".
  const bare = text.replace(/^(the|a|an|some) /, '');
  if (bare.startsWith(typed)) return 3;
  if (text.startsWith(typed)) return bare === text || typed.length > text.length - bare.length ? 3 : 2;
  if (text.split(/[\s']+/).some((part) => part.startsWith(typed))) return 2;
  for (const [key, others] of Object.entries(SYNONYMS)) {
    if (!text.includes(key)) continue;
    if (others.some((other) => other.startsWith(typed))) return 1;
  }
  return 0;
}

/**
 * What can come next after these chips, likeliest first, narrowed by the
 * letters typed so far. `complete` says that the chips already make a whole
 * sentence, whatever else could still be added.
 */
export function suggest(sim: Sim, listener: Character, tokens: readonly VoiceToken[], typed = ''): { options: Suggestion[]; complete: boolean } {
  const letters = typed.trim().toLowerCase();
  const found: { option: Suggestion; fit: number; rank: number; turn: number }[] = [];
  const turns: Record<SentenceKind, number> = { command: 0, tell: 0, ask: 0, promise: 0 };
  let complete = false;
  let rank = 0;
  const add = (form: Form, chipsToAdd: VoiceToken[], label: string, icon: string, fit: number): void => {
    rank++;
    if (fit === 0) return;
    const ends = form.slots.length === tokens.length + chipsToAdd.length;
    const known = found.find((f) => f.option.tokens.length === chipsToAdd.length && f.option.tokens.every((t, i) => sameToken(t, chipsToAdd[i]!)));
    if (known) {
      known.option.ends ||= ends;
      known.fit = Math.max(known.fit, fit);
      return;
    }
    found.push({ option: { tokens: chipsToAdd, label, icon, kind: form.kind, ends }, fit, rank, turn: turns[form.kind]++ });
  };

  for (const form of formsFor(sim, listener)) {
    if (!starts(sim, form, tokens)) continue;
    if (form.slots.length === tokens.length) {
      if (form.mean(tokens)) complete = true;
      continue;
    }
    const slot = form.slots[tokens.length]!;
    const icon = tokens.length === 0 ? KIND_ICON[form.kind] : '';
    switch (slot.s) {
      case 'w': {
        const fit = typedFits(slot.text, letters);
        if (fit > 0 || letters === '') {
          add(form, [word(slot.text)], slot.text, icon, fit);
          break;
        }
        // Typed a later word of it: offer the way there in one go ("bath" gives "Take a bath").
        const chipsAhead: VoiceToken[] = [word(slot.text)];
        for (let i = tokens.length + 1; i < form.slots.length; i++) {
          const next = form.slots[i]!;
          if (next.s !== 'w') break;
          chipsAhead.push(word(next.text));
          if (typedFits(next.text, letters) > 0) {
            add(form, [...chipsAhead], chipsAhead.map((t) => chipText(sim, t)).join(' '), icon, 1);
            break;
          }
        }
        break;
      }
      case 'person':
        for (const c of sim.characters) {
          if (slot.ok && !slot.ok(c)) continue;
          add(form, [{ t: 'person', id: c.id }], c.name, '🧑', typedFits(c.name, letters));
        }
        break;
      case 'object': {
        // One of each kind: the nearest. Any other can be clicked in the world.
        const nearest = new Map<string, WorldObject>();
        for (const object of sim.world.objects) {
          if (!slot.ok(object)) continue;
          const known = nearest.get(object.type.id);
          if (!known || distance(listener, object) < distance(listener, known)) nearest.set(object.type.id, object);
        }
        for (const object of [...nearest.values()].sort((a, b) => distance(listener, a) - distance(listener, b))) {
          const spoken = sim.lang?.names[object.type.id];
          const fit = Math.max(typedFits(the(object.type.name), letters), spoken ? typedFits(spoken, letters) : 0);
          add(form, [{ t: 'object', index: object.index }], the(object.type.name), objectIcon(sim, object), fit);
        }
        break;
      }
      case 'room':
        for (const room of sim.world.rooms) add(form, [{ t: 'room', id: room.id }], the(lowerFirst(room.name)), '🚪', typedFits(room.name, letters));
        break;
      case 'item':
        for (const id of slot.ids) add(form, [{ t: 'item', id }], id, ITEM_ICON[id] ?? '🎁', typedFits(id, letters));
        break;
      case 'thing':
        for (const item of sim.items) {
          if (!slot.ok(item)) continue;
          const name = itemName(sim, item);
          add(form, [{ t: 'thing', id: item.id }], name, item.icon, typedFits(name, letters));
        }
        break;
    }
  }
  // With nothing typed the four kinds of sentence take turns, so that each is in sight; typed letters put the closest first.
  if (letters === '') found.sort((a, b) => a.turn - b.turn || a.rank - b.rank);
  else found.sort((a, b) => b.fit - a.fit || a.rank - b.rank);
  return { options: found.map((f) => f.option), complete };
}
