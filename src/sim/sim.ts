import { ActionCatalog, socialAction, type ActionDef } from './agent/actions.ts';
import { createCharacter, tileOf, type Character, type PersonDef } from './agent/character.ts';
import { MIN_SCORE, appeal, socialAppeal } from './agent/decide.ts';
import { NATURAL_AFFINITY, START_TRUST, addStress, react, relieve } from './agent/feelings.ts';
import { endTask, startTask, updateLife, updateMood, whyNot } from './agent/life.ts';
import { startSocial } from './agent/social.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE, dateAtTick, type GameDate } from './core/calendar.ts';
import { Concepts } from './mind/concepts.ts';
import { fearOf, forgetEmpty } from './mind/mind.ts';
import { remember } from './mind/memory.ts';
import { deedOf, mended, type Deed } from './mind/secrets.ts';
import { objectRef, person, type Clause, type Thought } from './mind/thought.ts';
import { Rng } from './core/rng.ts';
import { challengeMeltdown, isTrue, noteVoice, updateChallenges } from './family/challenges.ts';
import { afterRow, noteTrouble, updateTrouble } from './family/director.ts';
import { updateDreams, whisper } from './family/dreams.ts';
import { updateGrowth } from './family/growth.ts';
import { newFamily, updateWeek, type FamilyState, type LifeData } from './family/week.ts';
import { fill, lowerFirst, the } from './core/text.ts';
import { startWalk, stepWalk, type Emit, type WalkEventKind } from './agent/walk.ts';
import { updateDeals } from './talk/conversation.ts';
import { Language, type LanguagePack } from './talk/pack.ts';
import { playCues } from './talk/humour.ts';
import { checkHomework } from './talk/intrigue.ts';
import { forgetOldTalk } from './talk/moves.ts';
import type { Cue, Deal, Nickname, Talk, Utterance } from './talk/types.ts';
import { carried, createItems, moveItem, placeText, itemName, POCKETS, type Item, type ItemDef, type Place } from './things/items.ts';
import { keyMissing, updateThings } from './things/quests.ts';
import type { VoiceToken } from './voice/grammar.ts';
import { answerAppeal, judge, setHidden, tellDeed, tellFact, updateVoice, voiceSays, type Appeal, type VoicePromise } from './voice/voice.ts';
import type { DoorState, MapData, ObjectTypeDef, TilePos, WorldObject } from './world/types.ts';
import { World } from './world/world.ts';

/**
 * Everything the player (or a test) can do to the world goes through these
 * commands and one queue, so a game can be recorded and replayed.
 */
export type Command =
  /** The Voice orders a character to do something at an object (docs/design.md section 9.3). */
  | { type: 'do'; character: number; object: number; action: string }
  /** The Voice orders a character to do something to another: a hug, a row. */
  | { type: 'do-to'; character: number; target: number; action: string }
  | { type: 'walk-to-tile'; character: number; target: TilePos }
  | { type: 'walk-to-object'; character: number; object: number }
  | { type: 'set-door'; door: number; state: DoorState }
  /** Tampering with an object's state (section 9.8). */
  | { type: 'set-object'; object: number; dirt?: number; broken?: boolean; stock?: number; items?: Record<string, number> }
  /**
   * The Voice tells a character something about an object, true or not
   * (section 9.4): that it works, that it holds food, or that it has some
   * particular `item` in it ("there is a cake in the fridge").
   */
  | { type: 'tell'; character: number; object: number; relation: 'works' | 'holds' | 'has'; value: boolean; item?: string }
  /** The Voice tells a character who did something: a secret revealed, or a lie planted (sections 8.5 and 9.4). */
  | { type: 'tell-deed'; character: number; deed: number; culprit: number }
  /** The Voice says a sentence from the Voice bar: a command, a statement, a question or a promise (section 9.2). */
  | { type: 'say'; character: number; words: VoiceToken[] }
  /** Praise or a scolding for what they have just finished (section 9.7). */
  | { type: 'praise'; character: number }
  | { type: 'scold'; character: number }
  /** The Voice answers a character who turned to it (section 9.9). */
  | { type: 'answer'; appeal: number; choice: number }
  /** Putting a small thing out of sight, or back (section 9.8). */
  | { type: 'hide'; object: number; hidden: boolean }
  /** The Voice moves a thing behind their backs: into a pocket, a cupboard, out of one (section 10.2). */
  | { type: 'move-item'; item: number; place: Place }
  /** The slider for how often the Director acts: 0 calm, 1 chaotic (section 12). */
  | { type: 'set-director'; level: number };

export type EventKind =
  | WalkEventKind
  | 'started'
  | 'woke'
  | 'cleaned'
  | 'repaired'
  | 'broke'
  | 'accident'
  | 'collapsed'
  | 'refused'
  | 'queued'
  | 'queue'
  | 'gave-up'
  | 'walked-in'
  | 'caught'
  | 'meltdown'
  | 'calmed'
  | 'mishap'
  | 'sick'
  | 'well'
  | 'retched'
  | 'chat'
  | 'hug'
  | 'cuddle'
  | 'row'
  | 'prank'
  | 'comfort'
  | 'grumbled'
  | 'sorry'
  | 'found'
  | 'found-out'
  | 'told'
  | 'greeted'
  | 'snubbed'
  | 'thanked'
  | 'avoided'
  | 'forgave'
  | 'feared'
  | 'overcame'
  | 'wished'
  | 'wish'
  | 'wish-lost'
  | 'learnt'
  | 'word'
  | 'agreed'
  | 'allowed'
  | 'forbade'
  | 'deal'
  | 'deal-kept'
  | 'deal-broken'
  | 'homework'
  // Truth, lies and humour (sections 8.5 and 8.6).
  | 'deed'
  | 'case'
  | 'asked'
  | 'told-off'
  | 'accused'
  | 'confessed'
  | 'unsolved'
  | 'lie'
  | 'gossip'
  | 'blackmail'
  | 'told-on'
  | 'sided'
  | 'joke'
  | 'laughed'
  | 'offended'
  | 'nickname'
  | 'running-joke'
  | 'prank-war'
  // The Voice (section 9).
  | 'voice'
  | 'answered'
  | 'promised'
  | 'promise-kept'
  | 'promise-broken'
  | 'praised'
  | 'scolded'
  | 'appeal'
  | 'appeal-ignored'
  // Things and access (sections 6 and 10.2).
  | 'took'
  | 'gave'
  | 'put'
  | 'put-back'
  | 'dropped'
  | 'missed'
  | 'returned'
  | 'locked-up'
  | 'unlocked'
  | 'locked-out'
  | 'let-in'
  | 'climbed-in'
  | 'slept-out'
  | 'sneaked-out'
  | 'punished'
  // A full life (sections 10, 12 and 13).
  | 'left'
  | 'came-home'
  | 'stayed-home'
  | 'alarm'
  | 'work'
  | 'school'
  | 'report'
  | 'wages'
  | 'bills'
  | 'pocket-money'
  | 'shopped'
  | 'short'
  | 'ritual'
  | 'ritual-part'
  | 'missed-ritual'
  | 'no-dinner'
  | 'bedtime'
  | 'skill'
  | 'great-day'
  | 'coping'
  | 'dream'
  | 'dream-told'
  | 'mumbled'
  | 'sleep-talk'
  | 'whispered'
  | 'director'
  | 'power'
  | 'storm'
  | 'scuffle'
  | 'separated'
  | 'fire'
  | 'doused'
  | 'burnt-out'
  | 'brigade-called'
  | 'brigade'
  | 'fire-out'
  | 'challenge'
  // The chore rota and the curfew (section 10).
  | 'rota'
  | 'chore'
  | 'chore-claimed'
  | 'chore-told'
  | 'chore-skipped'
  | 'unfair'
  | 'evening'
  | 'curfew'
  | 'slipped-out'
  | 'got-away'
  | 'grounded';

/** What is worth remembering: these go into the Chronicle (docs/design.md section 2). */
export const NOTABLE: ReadonlySet<EventKind> = new Set<EventKind>([
  'broke',
  'repaired',
  'accident',
  'collapsed',
  'queue',
  'gave-up',
  'walked-in',
  'caught',
  'meltdown',
  'calmed',
  'mishap',
  'sick',
  'well',
  'retched',
  'hug',
  'row',
  'prank',
  'comfort',
  'sorry',
  'found-out',
  'snubbed',
  'thanked',
  'feared',
  'overcame',
  'wish',
  'word',
  'forbade',
  'deal',
  'deal-kept',
  'deal-broken',
  'deed',
  'case',
  'told-off',
  'accused',
  'confessed',
  'unsolved',
  'lie',
  'gossip',
  'blackmail',
  'told-on',
  'sided',
  'offended',
  'nickname',
  'running-joke',
  'prank-war',
  'promise-kept',
  'promise-broken',
  // Things and access (step 8).
  'missed',
  'returned',
  'locked-out',
  'let-in',
  'climbed-in',
  'slept-out',
  'sneaked-out',
  'punished',
  // A full life (step 9).
  'work',
  'school',
  'report',
  'short',
  'ritual',
  'missed-ritual',
  'skill',
  'great-day',
  'coping',
  'dream-told',
  'sleep-talk',
  'director',
  'scuffle',
  'fire',
  'brigade',
  'fire-out',
  'challenge',
  // The chore rota and the curfew.
  'chore-claimed',
  'chore-skipped',
  'unfair',
  'curfew',
  'slipped-out',
  'got-away',
  'grounded',
]);

/**
 * Each notable kind of event as a verb, so that what happened is kept as a
 * thought and can be told in words later, by anyone (section 8.1).
 */
export const EVENT_VERBS: Partial<Record<EventKind, string>> = {
  broke: 'break',
  repaired: 'repair',
  accident: 'have-accident',
  collapsed: 'collapse',
  queue: 'queue-for',
  'gave-up': 'give-up-on',
  'walked-in': 'walk-in-on',
  caught: 'catch',
  meltdown: 'melt-down',
  calmed: 'calm-down',
  mishap: 'have-mishap',
  sick: 'fall-ill',
  well: 'recover',
  retched: 'be-sick',
  hug: 'hug',
  row: 'row-with',
  prank: 'prank',
  comfort: 'comfort',
  sorry: 'apologise-to',
  'found-out': 'find-out',
  snubbed: 'snub',
  thanked: 'thank',
  feared: 'face-fear',
  overcame: 'overcome-fear',
  wish: 'fulfil-wish',
};
const MAX_CHRONICLE = 4000;
/** How much an order that goes against the grain adds to Stress (section 4.7). */
const UNWELCOME_ORDER = 13;
const INTERRUPTED = 4;

export interface SimEvent {
  tick: number;
  kind: EventKind;
  character: number;
  door?: number;
  object?: number;
  /** The other person involved, if any. */
  person?: number;
  /** A plain sentence for the console and the status line. */
  text: string;
  /** What happened as a thought, for the events the Chronicle keeps. */
  thought?: Thought;
}

export interface SimOptions {
  map: MapData;
  objectTypes: readonly ObjectTypeDef[];
  /** What each object type offers. */
  adverts: Readonly<Record<string, readonly ActionDef[]>>;
  people: readonly PersonDef[];
  seed: number;
  /** Whether characters decide for themselves. Off for walking tests. Default on. */
  autonomy?: boolean;
  /** The language they speak. Without one they think and act the same, in silence. */
  language?: LanguagePack;
  /** The week: jobs, school, money, rituals and the Director (section 10). Without it nobody leaves the lot. */
  life?: LifeData;
  /** What the household owns and carries (section 10.2). */
  belongings?: readonly ItemDef[];
}

const MAX_EVENTS = 500;
/** How long a character stands where the player sent them before going their own way. */
const LINGER_TICKS = 5 * TICKS_PER_GAME_MINUTE;

/** The whole simulation. No graphics, no real clock, no Math.random. */
export class Sim {
  tick = 0;
  autonomy: boolean;
  readonly rng: Rng;
  /** A stream of its own for the choice of words: how a thing is put does not shift the dice of what happens. */
  readonly wordRng: Rng;
  readonly world: World;
  readonly objectTypes: readonly ObjectTypeDef[];
  /** The language spoken, or null for a silent house (section 8.1). */
  readonly lang: Language | null;
  readonly catalog: ActionCatalog;
  /** Shared common sense: what is where, what it allows, what that fixes (section 7). */
  readonly concepts: Concepts;
  readonly characters: Character[] = [];
  /** The most recent events, oldest first. */
  readonly events: SimEvent[] = [];
  /** The family's story so far: every event worth remembering, oldest first. */
  readonly chronicle: SimEvent[] = [];
  /** How many events have happened in total, and of each kind. The log itself only keeps the latest. */
  eventCount = 0;
  readonly eventCounts: Partial<Record<EventKind, number>> = {};
  /** What was said lately, oldest first: the transcript (section 8.7). */
  readonly said: Utterance[] = [];
  saidCount = 0;
  /** The conversations going on. */
  readonly talks: Talk[] = [];
  talkCount = 0;
  /** Promises not yet kept or broken (section 8.4). */
  readonly deals: Deal[] = [];
  dealCount = 0;
  /** What was done that someone would be blamed for: the truth of it (section 8.5). The player sees every secret. */
  readonly deeds: Deed[] = [];
  deedCount = 0;
  /** The things that break at a knock, by object index. */
  readonly fragile: number[];
  /** Names earned from deeds (section 8.6). */
  readonly nicknames: Nickname[] = [];
  /** Lines waiting for their moment: answers called across a room. */
  readonly cues: Cue[] = [];
  /** What the Voice has promised and not yet delivered (section 9.6). */
  readonly promises: VoicePromise[] = [];
  promiseCount = 0;
  /** Characters waiting for the Voice to answer them (section 9.9). */
  readonly appeals: Appeal[] = [];
  appealCount = 0;
  errandCount = 0;
  /** How often the Voice was told something against better knowledge. The log does not say which answers those were. */
  liesToVoice = 0;
  /** Everything that is owned and carried (section 10.2). An item's id is its place in this list. */
  readonly items: Item[] = [];
  /** The week's data, or null for a house where nobody goes anywhere. */
  readonly life: LifeData | null;
  /** What the household as a whole is in the middle of: money, rituals, trouble (section 10). */
  family: FamilyState;
  /** Reports from the walking code. */
  readonly walkEmit: Emit = (kind, c, detail) => this.recordWalk(kind, c, detail);

  private readonly queue: Command[] = [];

  constructor(options: SimOptions) {
    this.rng = new Rng(options.seed);
    this.wordRng = new Rng((options.seed ^ 0x5eed1e55) >>> 0);
    this.objectTypes = options.objectTypes;
    this.lang = options.language ? new Language(options.language) : null;
    this.world = new World(options.map, options.objectTypes);
    this.catalog = new ActionCatalog(options.objectTypes, options.adverts);
    this.concepts = new Concepts(this.world, this.catalog, options.objectTypes);
    this.fragile = this.world.objects.filter((o) => o.type.fragile).map((o) => o.index);
    this.autonomy = options.autonomy ?? true;
    this.life = options.life ?? null;
    this.family = newFamily(this.life);
    const claims = new Map<number, number>();
    const spawned = new Set<number>();
    options.people.forEach((def, i) => {
      // Each gets a bed of their kind with room left in it, in their own room if they have one.
      const beds = this.world.objects.filter((o) => o.type.id === def.bedType && (claims.get(o.index) ?? 0) < (o.type.capacity ?? 1));
      const bed = beds.find((o) => this.world.roomOf(o)?.owners.includes(def.name)) ?? beds.find((o) => (this.world.roomOf(o)?.owners.length ?? 0) === 0) ?? beds[0];
      if (bed) claims.set(bed.index, (claims.get(bed.index) ?? 0) + 1);
      // The first starts where the map says; the others beside their own beds.
      let at = options.map.spawn;
      if (i > 0 && bed) at = bed.useTiles.find((t) => !spawned.has(this.world.nodeId(t))) ?? bed.useTiles[0] ?? at;
      spawned.add(this.world.nodeId(at));
      this.characters.push(createCharacter(i, def, at, bed ? bed.index : null));
    });
    if (this.characters.length === 0) throw new Error('A game needs at least one person');
    // How they stand with one another to begin with (section 4.8).
    options.people.forEach((def, i) => {
      const c = this.characters[i]!;
      for (const other of this.characters) {
        const role = other === c ? undefined : def.family?.[other.name];
        if (role) c.relations[other.id] = { role, affinity: NATURAL_AFFINITY[role], trust: START_TRUST };
      }
      updateMood(c);
    });
    if (options.belongings) createItems(this, options.belongings);
  }

  get date(): GameDate {
    return dateAtTick(this.tick);
  }

  /** True when every character is asleep: the night can run fast (section 2). */
  get everyoneAsleep(): boolean {
    return this.characters.every((c) => c.pose.asleep || c.away !== null);
  }

  /** Queues a command. It takes effect at the start of the next tick. */
  enqueue(command: Command): void {
    this.queue.push(command);
  }

  /** Advances the world by one tick. */
  step(): void {
    for (const command of this.queue.splice(0)) this.apply(command);
    // With the week's data somebody has to go shopping; without it the fridge fills itself.
    if (!this.life && this.tick > 0 && this.tick % TICKS_PER_DAY === 0) this.deliver();
    if (this.tick % TICKS_PER_GAME_HOUR === 0) this.hourly();
    if (this.cues.length > 0) playCues(this);
    if (this.tick % TICKS_PER_GAME_MINUTE === 0) {
      updateVoice(this);
      updateThings(this);
      if (this.life) {
        updateWeek(this);
        updateGrowth(this);
        updateDreams(this);
        updateTrouble(this);
        updateChallenges(this);
      }
    }
    for (const c of this.characters) {
      // Off the lot, nothing happens to them here.
      if (c.away) continue;
      updateLife(this, c);
      stepWalk(this.world, c, this.walkEmit);
    }
    this.tick++;
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  /** The changing state as plain data. The start of the save format. */
  snapshot(): unknown {
    return {
      version: 10,
      family: structuredClone(this.family),
      tick: this.tick,
      rng: this.rng.state,
      wordRng: this.wordRng.state,
      doors: this.world.doors.map((d) => d.state),
      doorLocks: this.world.doors.map((d) => d.lockedBy),
      rooms: this.world.rooms.map((r) => ({ user: r.user, queue: [...r.queue] })),
      objects: this.world.objects.map((o) => ({ users: [...o.users], dirt: o.dirt, broken: o.broken, stock: o.stock, items: { ...o.items }, hidden: o.hidden })),
      characters: structuredClone(this.characters),
      talks: structuredClone(this.talks),
      talkCount: this.talkCount,
      deals: structuredClone(this.deals),
      dealCount: this.dealCount,
      said: this.said.map((u) => ({ ...u, heard: [...u.heard] })),
      saidCount: this.saidCount,
      deeds: structuredClone(this.deeds),
      deedCount: this.deedCount,
      nicknames: structuredClone(this.nicknames),
      cues: structuredClone(this.cues),
      promises: structuredClone(this.promises),
      promiseCount: this.promiseCount,
      appeals: structuredClone(this.appeals),
      items: structuredClone(this.items),
      doorLocked: this.world.doors.map((d) => d.lock),
      appealCount: this.appealCount,
      errandCount: this.errandCount,
      liesToVoice: this.liesToVoice,
    };
  }

  /** The whole game as text: everything that changes, and nothing that the map and the data files already say. */
  save(): string {
    return JSON.stringify({ state: this.snapshot(), events: this.events, chronicle: this.chronicle, eventCount: this.eventCount, eventCounts: this.eventCounts });
  }

  /**
   * Puts a saved game back. The simulation must have been made with the same
   * map, people and data as the one that was saved: a save holds what has
   * changed, by id, not the house itself.
   */
  load(text: string): void {
    const data = JSON.parse(text) as { state: Record<string, unknown>; events: SimEvent[]; chronicle: SimEvent[]; eventCount: number; eventCounts: Partial<Record<EventKind, number>> };
    const s = data.state as {
      version: number;
      tick: number;
      rng: number;
      wordRng: number;
      doors: DoorState[];
      doorLocks: (number | null)[];
      rooms: { user: number | null; queue: number[] }[];
      objects: { users: number[]; dirt: number; broken: boolean; stock: number; items: Record<string, number>; hidden: boolean }[];
      characters: Character[];
      family: FamilyState;
      [key: string]: unknown;
    };
    if (s.version !== 10 && s.version !== 9) throw new Error(`This save is from another version of the game (${s.version}).`);
    if (s.characters.length !== this.characters.length || s.objects.length !== this.world.objects.length || s.doors.length !== this.world.doors.length) throw new Error('This save is of another household.');
    this.tick = s.tick;
    this.rng.state = s.rng;
    this.wordRng.state = s.wordRng;
    this.world.doors.forEach((door, i) => {
      door.state = s.doors[i]!;
      door.lockedBy = s.doorLocks[i]!;
    });
    this.world.rooms.forEach((room, i) => {
      room.user = s.rooms[i]!.user;
      room.queue = [...s.rooms[i]!.queue];
    });
    this.world.objects.forEach((object, i) => {
      const saved = s.objects[i]!;
      object.users = [...saved.users];
      object.dirt = saved.dirt;
      object.broken = saved.broken;
      object.stock = saved.stock;
      object.items = { ...saved.items };
      object.hidden = saved.hidden;
    });
    const put = <T>(list: T[], saved: unknown): void => {
      list.splice(0, list.length, ...(saved as T[]));
    };
    put(this.characters, s.characters);
    put(this.talks, s.talks);
    put(this.deals, s.deals);
    put(this.said, s.said);
    put(this.deeds, s.deeds);
    put(this.nicknames, s.nicknames);
    put(this.cues, s.cues);
    put(this.promises, s.promises);
    put(this.appeals, s.appeals);
    put(this.items, s.items);
    put(this.events, data.events);
    put(this.chronicle, data.chronicle);
    this.family = s.family;
    if (s.version === 9) {
      // A save from before the chore rota and the curfew: nobody has a chore yet, and nobody is grounded.
      Object.assign(this.family, { rota: [], rotaDay: -1, choresGiven: {}, choresDone: {}, choresSkipped: {} });
      for (const c of this.characters) Object.assign(c, { grounded: 0, evening: null, waitingUp: null, lateWarned: -1 });
    }
    this.talkCount = s.talkCount as number;
    this.dealCount = s.dealCount as number;
    this.saidCount = s.saidCount as number;
    this.deedCount = s.deedCount as number;
    this.promiseCount = s.promiseCount as number;
    this.appealCount = s.appealCount as number;
    this.errandCount = s.errandCount as number;
    this.liesToVoice = s.liesToVoice as number;
    this.eventCount = data.eventCount;
    for (const key of Object.keys(this.eventCounts)) delete this.eventCounts[key as EventKind];
    Object.assign(this.eventCounts, data.eventCounts);
    this.queue.length = 0;
  }

  /** Adds an event to the log. */
  record(kind: EventKind, c: Character, text: string, detail: { door?: number; object?: number; person?: number; thought?: Thought }): void {
    const event: SimEvent = { tick: this.tick, kind, character: c.id, text };
    if (detail.door !== undefined) event.door = detail.door;
    if (detail.object !== undefined) event.object = detail.object;
    if (detail.person !== undefined) event.person = detail.person;
    this.events.push(event);
    if (NOTABLE.has(kind)) {
      event.thought = detail.thought ?? this.thoughtOf(kind, c, detail);
      this.chronicle.push(event);
      if (this.chronicle.length > MAX_CHRONICLE) this.chronicle.shift();
    }
    if (this.events.length > MAX_EVENTS) this.events.shift();
    this.eventCount++;
    this.eventCounts[kind] = (this.eventCounts[kind] ?? 0) + 1;
    if (this.life) {
      noteTrouble(this, kind);
      if (kind === 'row' && detail.person !== undefined) afterRow(this, c, this.characters[detail.person]!);
      if (kind === 'meltdown') challengeMeltdown(this);
    }
  }

  /** The event as a thought: who did what to whom or to what. */
  private thoughtOf(kind: EventKind, c: Character, detail: { object?: number; person?: number }): Thought {
    const object = detail.object === undefined ? null : this.world.objects[detail.object]!;
    const thing = object ? objectRef(object.type.id, object.index) : undefined;
    const content: Clause = { subject: person(c.id), verb: EVENT_VERBS[kind] ?? kind, time: 'past' };
    if (kind === 'broke' && thing) content.subject = thing;
    else if (kind === 'caught' && detail.person !== undefined) {
      // Recorded under the one who was caught; told as the one who caught them.
      content.subject = person(detail.person);
      content.object = person(c.id);
    } else if (detail.person !== undefined) content.object = person(detail.person);
    else if (thing) content.object = thing;
    return { act: 'Inform', content };
  }

  /** The morning delivery: the fridge is full again (until there is shopping to do, in step 9). */
  private deliver(): void {
    for (const object of this.world.objects) {
      if (!object.type.stock) continue;
      object.stock = object.type.stock;
      for (const c of this.characters) forgetEmpty(c, object);
    }
  }

  /** Once a game hour: the school day's homework, promises come due, and a clean slate each morning (section 10.1). */
  private hourly(): void {
    updateDeals(this);
    // A punishment runs its two days, whatever the hour.
    for (const c of this.characters) if (c.forbidden?.punished && this.tick >= c.forbidden.until) c.forbidden = null;
    const sinceMorning = this.tick % TICKS_PER_DAY;
    if (sinceMorning === 0) {
      // A new day: yesterday's homework and yesterday's "no" are over.
      for (const c of this.characters) {
        c.homework = 'none';
        if (!c.forbidden?.punished) c.forbidden = null;
        if (c.beliefs.some((b) => b.relation === 'homework')) c.beliefs = c.beliefs.filter((b) => b.relation !== 'homework');
        forgetOldTalk(c, this.tick);
      }
    }
    // Home from school at three, with homework. (School itself comes in step 9.)
    if (!this.life && sinceMorning === 9 * TICKS_PER_GAME_HOUR && !this.date.isWeekend) {
      for (const c of this.characters) if (c.stage === 'teen') c.homework = 'due';
    }
    // Eight in the evening: a parent may look in the schoolbag.
    if (sinceMorning === 14 * TICKS_PER_GAME_HOUR) checkHomework(this);
  }

  /** How often an event of this kind has happened since the start. */
  countOf(kind: EventKind): number {
    return this.eventCounts[kind] ?? 0;
  }

  /** What the Voice did goes on record, for the challenges (section 12). */
  private log(command: Command): void {
    switch (command.type) {
      case 'do':
      case 'do-to':
        noteVoice(this, 'command', command.character, command.action);
        break;
      case 'walk-to-tile':
      case 'walk-to-object':
        noteVoice(this, 'command', command.character);
        break;
      case 'tell':
        noteVoice(this, isTrue(this, { what: 'fact', object: command.object, relation: command.relation, value: command.value, ...(command.item ? { item: command.item } : {}) }) ? 'truth' : 'lie', command.character);
        break;
      case 'tell-deed':
        noteVoice(this, isTrue(this, { what: 'deed', deed: command.deed, culprit: command.culprit }) ? 'truth' : 'lie', command.character);
        break;
      case 'praise':
      case 'scold':
        noteVoice(this, 'judge', command.character, command.type);
        break;
      case 'set-door':
      case 'set-object':
      case 'hide':
      case 'move-item':
        noteVoice(this, 'tamper', null);
        break;
      default:
        break;
    }
  }

  private apply(command: Command): void {
    if (this.life) {
      // Nobody can be spoken to who is not at home.
      const who = 'character' in command ? this.characters[command.character] : undefined;
      if (who?.away) {
        this.record('refused', who, `${who.name} is not at home.`, {});
        return;
      }
      // Nor can anything be done to them.
      const target = command.type === 'do-to' ? this.characters[command.target] : undefined;
      if (who && target?.away) {
        this.record('refused', who, `${target.name} is not at home.`, { person: target.id });
        return;
      }
      this.log(command);
    }
    switch (command.type) {
      case 'do': {
        const c = this.characters[command.character];
        const object = this.world.objects[command.object];
        if (c && object) this.order(c, object, command.action);
        break;
      }
      case 'do-to': {
        const c = this.characters[command.character];
        const other = this.characters[command.target];
        if (c && other) this.orderTo(c, other, command.action);
        break;
      }
      case 'walk-to-tile': {
        const c = this.characters[command.character];
        if (!c || this.tooUpset(c)) break;
        endTask(this, c, false);
        c.wandering = false;
        if (startWalk(this.world, c, [command.target], null, this.walkEmit)) c.linger = LINGER_TICKS;
        break;
      }
      case 'walk-to-object': {
        const c = this.characters[command.character];
        const object = this.world.objects[command.object];
        if (!c || !object || this.tooUpset(c)) break;
        endTask(this, c, false);
        c.wandering = false;
        if (startWalk(this.world, c, object.useTiles, object, this.walkEmit)) c.linger = LINGER_TICKS;
        break;
      }
      case 'set-door': {
        const door = this.world.doors[command.door];
        if (!door) break;
        door.state = command.state;
        // Unlocked from outside: whoever locked themselves in has lost their lock.
        if (command.state !== 'locked') door.lockedBy = null;
        break;
      }
      case 'set-object': {
        const object = this.world.objects[command.object];
        if (!object) break;
        if (command.dirt !== undefined) object.dirt = Math.max(0, Math.min(100, command.dirt));
        if (command.broken !== undefined) {
          object.broken = command.broken;
          if (!command.broken) mended(this, object);
        }
        if (command.stock !== undefined && object.type.stock) object.stock = Math.max(0, Math.min(object.type.stock, command.stock));
        if (command.items !== undefined && object.type.stock) {
          object.items = {};
          for (const [item, count] of Object.entries(command.items)) if (count > 0) object.items[item] = Math.floor(count);
        }
        break;
      }
      case 'tell': {
        const c = this.characters[command.character];
        const object = this.world.objects[command.object];
        if (!c || !object || (command.relation !== 'works' && !object.type.stock)) break;
        if (command.relation === 'has' && !command.item) break;
        const statement = { what: 'fact' as const, object: object.index, relation: command.relation, value: command.value, ...(command.item ? { item: command.item } : {}) };
        // Said to a sleeper, it goes into the dream (section 7.1).
        if (this.life && c.pose.asleep) whisper(this, c, statement);
        else tellFact(this, c, statement);
        break;
      }
      case 'tell-deed': {
        const c = this.characters[command.character];
        const deed = deedOf(this, command.deed);
        const culprit = this.characters[command.culprit];
        if (!c || !deed || !culprit) break;
        if (this.life && c.pose.asleep) whisper(this, c, { what: 'deed', deed: deed.id, culprit: culprit.id });
        else tellDeed(this, c, deed, culprit);
        break;
      }
      case 'say': {
        const c = this.characters[command.character];
        const meaning = c ? voiceSays(this, c, command.words) : null;
        if (!this.life || !c || !meaning) break;
        if (meaning.kind === 'tell') noteVoice(this, isTrue(this, meaning.statement) ? 'truth' : 'lie', c.id);
        else if (meaning.kind === 'tell-place') {
          const place = this.items[meaning.item]?.place;
          const so = place !== undefined && (meaning.object !== undefined ? place.at === 'object' && place.index === meaning.object : place.at === 'pocket' && place.who === meaning.person);
          noteVoice(this, so ? 'truth' : 'lie', c.id);
        } else if (meaning.kind !== 'ask' && meaning.kind !== 'promise') noteVoice(this, 'command', c.id, meaning.kind === 'do' ? meaning.action : undefined);
        break;
      }
      case 'set-director':
        this.family.director = Math.max(0, Math.min(1, command.level));
        break;
      case 'praise':
      case 'scold': {
        const c = this.characters[command.character];
        if (c) judge(this, c, command.type === 'praise');
        break;
      }
      case 'answer':
        answerAppeal(this, command.appeal, command.choice);
        break;
      case 'move-item': {
        const item = this.items[command.item];
        const place = command.place;
        if (!item) break;
        if (place.at === 'pocket' && !this.characters[place.who]) break;
        // Pockets hold only so much, whoever fills them.
        if (place.at === 'pocket' && !(item.place.at === 'pocket' && item.place.who === place.who) && carried(this, this.characters[place.who]!).length >= POCKETS) break;
        if (place.at === 'object' && !this.world.objects[place.index]?.type.holds) break;
        if (place.at === 'floor' && !this.world.isWalkable(place.level, place.x, place.y)) break;
        // Nobody sees it go: where they think it is stays as it was.
        moveItem(this, item, place);
        this.record('told', this.characters[item.owner ?? 0]!, `The Voice moved ${itemName(this, item)}: it is ${placeText(this, place)} now.`, {});
        break;
      }
      case 'hide': {
        const object = this.world.objects[command.object];
        if (!object || !object.type.small) break;
        // Whoever is at it is left standing with nothing in their hands.
        if (command.hidden) for (const id of [...object.users]) endTask(this, this.characters[id]!, false);
        setHidden(this, object, command.hidden);
        break;
      }
    }
  }

  /** Why an order cannot be carried out, or null: the thing is broken, taken, gone, or not to be reached. */
  whyNotOrder(c: Character, object: WorldObject, actionId: string): string | null {
    const offered = this.catalog.menu(object).find((item) => item.action.id === actionId);
    if (!offered) return 'that cannot be done there just now';
    if (offered.blocked !== null) return `${the(object.type.name)} is ${offered.blocked}`;
    return whyNot(this, c, object, offered.action);
  }

  /** How an order sits with them: what they would do anyway, what goes against the grain, what they dread. */
  likes(c: Character, object: WorldObject, action: ActionDef): 'fine' | 'hates' | 'dreads' {
    if (fearOf(this, c, object, action) !== null) return 'dreads';
    const wanted = appeal(this, c, object, action);
    return wanted === null || wanted.score < MIN_SCORE ? 'hates' : 'fine';
  }

  likesTo(c: Character, other: Character, actionId: string): boolean {
    const action = socialAction(actionId);
    const wanted = action ? socialAppeal(this, c, other, action) : null;
    return wanted !== null && wanted.score >= MIN_SCORE;
  }

  /**
   * The Voice orders a character to do something at an object (section 9.3).
   * Only what the menu offers can be ordered: no second stages, no mending
   * what is whole. An order that cannot be carried out is refused, and
   * nothing is dropped for it; otherwise they always obey.
   */
  order(c: Character, object: WorldObject, actionId: string): { ok: boolean; unwelcome: boolean } {
    const failed = { ok: false, unwelcome: false };
    const action = this.catalog.find(object.type.id, actionId);
    // Second stages and the like are nobody's to order: not a refusal, just not a thing.
    if (!action || action.hidden) return failed;
    if (this.tooUpset(c)) return failed;
    const cannot = (reason: string): void =>
      this.record('refused', c, `${c.name} cannot ${lowerFirst(fill(action.label, object.type.name))}: ${reason}.`, { object: object.index });
    const reason = this.whyNotOrder(c, object, actionId);
    if (reason !== null) {
      cannot(reason);
      return failed;
    }
    // An order that goes against the grain builds up Stress (section 4.7).
    const liking = this.likes(c, object, action);
    const unwelcome = liking !== 'fine';
    const interrupted = c.task !== null && !c.task.commanded;
    // Being sent into what they dread costs double (section 4.6).
    const dreaded = liking === 'dreads';
    endTask(this, c, false);
    if (!startTask(this, c, object, action, true, 'the Voice said so')) {
      cannot('there is no way there');
      return failed;
    }
    if (dreaded && c.task) c.task.dreaded = true;
    this.resent(c, unwelcome, interrupted, dreaded);
    // What the Voice made them do against their will they do not forget (section 9).
    if (unwelcome) {
      const text = `The Voice made ${c.name} ${lowerFirst(fill(action.label, object.type.name))}.`;
      remember(c.recall, { tick: this.tick, what: 'ordered', actor: null, target: c.id, where: this.world.roomOf(object)?.id ?? null, weight: dreaded ? -22 : -8, source: 'own', by: 'voice', text, light: true }, c.id);
    }
    return { ok: true, unwelcome };
  }

  /** The Voice orders a character to do something to another: a hug, a row. */
  orderTo(c: Character, other: Character, actionId: string): { ok: boolean; unwelcome: boolean } {
    const failed = { ok: false, unwelcome: false };
    const action = socialAction(actionId);
    if (!action || c === other) return failed;
    if (this.tooUpset(c)) return failed;
    const cannot = (reason: string): void =>
      this.record('refused', c, `${c.name} cannot ${lowerFirst(action.label.replace('{name}', other.name))}: ${reason}.`, { person: other.id });
    const at = tileOf(other);
    if (other.away) {
      cannot(`${other.name} is not at home`);
      return failed;
    }
    if (other.pose.asleep) {
      cannot(`${other.name} is asleep`);
      return failed;
    }
    if (other.activity === 'on-stairs' || this.world.roomAtTile(at.level, at.x, at.y)?.bathroom) {
      cannot(`${other.name} cannot be got at just now`);
      return failed;
    }
    const unwelcome = !this.likesTo(c, other, actionId);
    const interrupted = c.task !== null && !c.task.commanded;
    endTask(this, c, false);
    if (!startSocial(this, c, other, action, true, 'the Voice said so')) {
      cannot(`${other.name} cannot be got at just now`);
      return failed;
    }
    this.resent(c, unwelcome, interrupted);
    return { ok: true, unwelcome };
  }

  /** The Voice sends a character somewhere: to the nearest of these tiles. */
  sendTo(c: Character, tiles: readonly TilePos[]): boolean {
    if (tiles.length === 0 || this.tooUpset(c)) return false;
    endTask(this, c, false);
    c.wandering = false;
    if (!startWalk(this.world, c, [...tiles], null, this.walkEmit)) return false;
    c.linger = LINGER_TICKS;
    return true;
  }

  /** Someone in a meltdown cannot be commanded (section 4.7). */
  private tooUpset(c: Character): boolean {
    if (!c.meltdown) return false;
    this.record('refused', c, `${c.name} is in no state to listen.`, {});
    return true;
  }

  /** What being ordered about does to them. */
  private resent(c: Character, unwelcome: boolean, interrupted: boolean, dreaded = false): void {
    if (!unwelcome) {
      // Being told to do what they wanted anyway is no burden; it even helps a little (section 9.3).
      relieve(c, 2);
      return;
    }
    const before = c.stress;
    addStress(this, c, (UNWELCOME_ORDER + (interrupted ? INTERRUPTED : 0)) * (dreaded ? 2 : 1));
    if (!c.meltdown) {
      react(this, c, c.stress >= 50 ? '😠' : '😒');
      if (before < 50 && c.stress >= 50) this.record('grumbled', c, `${c.name} is fed up with being ordered about.`, {});
    }
  }

  private recordWalk(kind: WalkEventKind, c: Character, detail: { door?: number; object?: number }): void {
    const object = detail.object === undefined ? null : this.world.objects[detail.object]!;
    const door = detail.door === undefined ? null : this.world.doors[detail.door]!;
    // At a door they thought they had the key to: the key is gone (section 6.2).
    if (kind === 'no-route' && door && door.lock !== null && door.lockedBy === null && c.keysThought.includes(door.lock)) keyMissing(this, c, door.lock);
    let text: string;
    switch (kind) {
      case 'set-out':
        text = object ? `${c.name} set out for ${the(object.type.name)}.` : `${c.name} set out.`;
        break;
      case 'arrived':
        text = object ? `${c.name} reached ${the(object.type.name)}.` : `${c.name} arrived.`;
        break;
      case 'no-route':
        text = door
          ? `${c.name} found ${the(door.name)} locked.`
          : object
            ? `${c.name} cannot get to ${the(object.type.name)}.`
            : `${c.name} cannot get there.`;
        break;
      case 'door-opened':
        text = `${c.name} opened ${the(door!.name)}.`;
        break;
      case 'door-closed':
        text = `${c.name} closed ${the(door!.name)}.`;
        break;
    }
    this.record(kind, c, text, detail);
  }
}
