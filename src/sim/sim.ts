import { ActionCatalog, socialAction, type ActionDef } from './agent/actions.ts';
import { createCharacter, tileOf, type Character, type PersonDef } from './agent/character.ts';
import { MIN_SCORE, appeal, socialAppeal } from './agent/decide.ts';
import { NATURAL_AFFINITY, addStress, react, relieve } from './agent/feelings.ts';
import { endTask, startTask, updateLife, updateMood, whyNot } from './agent/life.ts';
import { startSocial } from './agent/social.ts';
import { TICKS_PER_GAME_MINUTE, dateAtTick, type GameDate } from './core/calendar.ts';
import { Rng } from './core/rng.ts';
import { fill, lowerFirst, the } from './core/text.ts';
import { startWalk, stepWalk, type Emit, type WalkEventKind } from './agent/walk.ts';
import type { DoorState, MapData, ObjectTypeDef, TilePos } from './world/types.ts';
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
  | { type: 'set-object'; object: number; dirt?: number; broken?: boolean };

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
  | 'grumbled';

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
]);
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
}

const MAX_EVENTS = 500;
/** How long a character stands where the player sent them before going their own way. */
const LINGER_TICKS = 5 * TICKS_PER_GAME_MINUTE;

/** The whole simulation. No graphics, no real clock, no Math.random. */
export class Sim {
  tick = 0;
  autonomy: boolean;
  readonly rng: Rng;
  readonly world: World;
  readonly catalog: ActionCatalog;
  readonly characters: Character[] = [];
  /** The most recent events, oldest first. */
  readonly events: SimEvent[] = [];
  /** The family's story so far: every event worth remembering, oldest first. */
  readonly chronicle: SimEvent[] = [];
  /** How many events have happened in total, and of each kind. The log itself only keeps the latest. */
  eventCount = 0;
  readonly eventCounts: Partial<Record<EventKind, number>> = {};
  /** Reports from the walking code. */
  readonly walkEmit: Emit = (kind, c, detail) => this.recordWalk(kind, c, detail);

  private readonly queue: Command[] = [];

  constructor(options: SimOptions) {
    this.rng = new Rng(options.seed);
    this.world = new World(options.map, options.objectTypes);
    this.catalog = new ActionCatalog(options.objectTypes, options.adverts);
    this.autonomy = options.autonomy ?? true;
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
        if (role) c.relations[other.id] = { role, affinity: NATURAL_AFFINITY[role], trust: 70 };
      }
      updateMood(c);
    });
  }

  get date(): GameDate {
    return dateAtTick(this.tick);
  }

  /** True when every character is asleep: the night can run fast (section 2). */
  get everyoneAsleep(): boolean {
    return this.characters.every((c) => c.pose.asleep);
  }

  /** Queues a command. It takes effect at the start of the next tick. */
  enqueue(command: Command): void {
    this.queue.push(command);
  }

  /** Advances the world by one tick. */
  step(): void {
    for (const command of this.queue.splice(0)) this.apply(command);
    for (const c of this.characters) {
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
      version: 3,
      tick: this.tick,
      rng: this.rng.state,
      doors: this.world.doors.map((d) => d.state),
      doorLocks: this.world.doors.map((d) => d.lockedBy),
      rooms: this.world.rooms.map((r) => ({ user: r.user, queue: [...r.queue] })),
      objects: this.world.objects.map((o) => ({ users: [...o.users], dirt: o.dirt, broken: o.broken })),
      characters: structuredClone(this.characters),
    };
  }

  /** Adds an event to the log. */
  record(kind: EventKind, c: Character, text: string, detail: { door?: number; object?: number; person?: number }): void {
    const event: SimEvent = { tick: this.tick, kind, character: c.id, text };
    if (detail.door !== undefined) event.door = detail.door;
    if (detail.object !== undefined) event.object = detail.object;
    if (detail.person !== undefined) event.person = detail.person;
    this.events.push(event);
    if (NOTABLE.has(kind)) {
      this.chronicle.push(event);
      if (this.chronicle.length > MAX_CHRONICLE) this.chronicle.shift();
    }
    if (this.events.length > MAX_EVENTS) this.events.shift();
    this.eventCount++;
    this.eventCounts[kind] = (this.eventCounts[kind] ?? 0) + 1;
  }

  /** How often an event of this kind has happened since the start. */
  countOf(kind: EventKind): number {
    return this.eventCounts[kind] ?? 0;
  }

  private apply(command: Command): void {
    switch (command.type) {
      case 'do': {
        const c = this.characters[command.character];
        const object = this.world.objects[command.object];
        // Only what the menu offers can be ordered: no second stages, no mending what is whole.
        const offered = object ? this.catalog.menu(object).find((item) => item.action.id === command.action) : undefined;
        if (!c || !object || !offered) break;
        const action = offered.action;
        if (this.tooUpset(c)) break;
        // An order that cannot be carried out is refused, and nothing is dropped for it.
        const cannot = (reason: string): void =>
          this.record('refused', c, `${c.name} cannot ${lowerFirst(fill(action.label, object.type.name))}: ${reason}.`, { object: object.index });
        const reason = offered.blocked !== null ? `${the(object.type.name)} is ${offered.blocked}` : whyNot(this, c, object, action);
        if (reason !== null) {
          cannot(reason);
          break;
        }
        // Otherwise the character always obeys (section 9.3): whatever they were doing stops.
        // But an order that goes against the grain builds up Stress (section 4.7).
        const wanted = appeal(this, c, object, action);
        const unwelcome = wanted === null || wanted.score < MIN_SCORE;
        const interrupted = c.task !== null && !c.task.commanded;
        endTask(this, c, false);
        if (startTask(this, c, object, action, true, 'the Voice said so')) this.resent(c, unwelcome, interrupted);
        else cannot('there is no way there');
        break;
      }
      case 'do-to': {
        const c = this.characters[command.character];
        const other = this.characters[command.target];
        const action = socialAction(command.action);
        if (!c || !other || !action || c === other) break;
        if (this.tooUpset(c)) break;
        const cannot = (reason: string): void =>
          this.record('refused', c, `${c.name} cannot ${lowerFirst(action.label.replace('{name}', other.name))}: ${reason}.`, { person: other.id });
        const at = tileOf(other);
        if (other.pose.asleep) {
          cannot(`${other.name} is asleep`);
          break;
        }
        if (other.activity === 'on-stairs' || this.world.roomAtTile(at.level, at.x, at.y)?.bathroom) {
          cannot(`${other.name} cannot be got at just now`);
          break;
        }
        const wanted = socialAppeal(this, c, other, action);
        const unwelcome = wanted === null || wanted.score < MIN_SCORE;
        const interrupted = c.task !== null && !c.task.commanded;
        endTask(this, c, false);
        if (startSocial(this, c, other, action, true, 'the Voice said so')) this.resent(c, unwelcome, interrupted);
        else cannot(`${other.name} cannot be got at just now`);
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
        if (door) door.state = command.state;
        break;
      }
      case 'set-object': {
        const object = this.world.objects[command.object];
        if (!object) break;
        if (command.dirt !== undefined) object.dirt = Math.max(0, Math.min(100, command.dirt));
        if (command.broken !== undefined) object.broken = command.broken;
        break;
      }
    }
  }

  /** Someone in a meltdown cannot be commanded (section 4.7). */
  private tooUpset(c: Character): boolean {
    if (!c.meltdown) return false;
    this.record('refused', c, `${c.name} is in no state to listen.`, {});
    return true;
  }

  /** What being ordered about does to them. */
  private resent(c: Character, unwelcome: boolean, interrupted: boolean): void {
    if (!unwelcome) {
      // Being told to do what they wanted anyway is no burden; it even helps a little (section 9.3).
      relieve(c, 2);
      return;
    }
    const before = c.stress;
    addStress(this, c, UNWELCOME_ORDER + (interrupted ? INTERRUPTED : 0));
    if (!c.meltdown) {
      react(this, c, c.stress >= 50 ? '😠' : '😒');
      if (before < 50 && c.stress >= 50) this.record('grumbled', c, `${c.name} is fed up with being ordered about.`, {});
    }
  }

  private recordWalk(kind: WalkEventKind, c: Character, detail: { door?: number; object?: number }): void {
    const object = detail.object === undefined ? null : this.world.objects[detail.object]!;
    const door = detail.door === undefined ? null : this.world.doors[detail.door]!;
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
