import { ActionCatalog, type ActionDef } from './agent/actions.ts';
import { createCharacter, type Character, type PersonDef } from './agent/character.ts';
import { endTask, startTask, updateLife, updateMood } from './agent/life.ts';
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
  /** The Voice orders a character to do something at an object (docs/DESIGN.md section 9.3). */
  | { type: 'do'; character: number; object: number; action: string }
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
  | 'refused';

export interface SimEvent {
  tick: number;
  kind: EventKind;
  character: number;
  door?: number;
  object?: number;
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
    const taken = new Set<number>();
    options.people.forEach((def, i) => {
      // Each gets a bed of their kind that nobody else has claimed.
      const bed = this.world.objects.find((o) => o.type.id === def.bedType && !taken.has(o.index));
      if (bed) taken.add(bed.index);
      const c = createCharacter(i, def, options.map.spawn, bed ? bed.index : null);
      updateMood(c);
      this.characters.push(c);
    });
    if (this.characters.length === 0) throw new Error('A game needs at least one person');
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
      version: 2,
      tick: this.tick,
      rng: this.rng.state,
      doors: this.world.doors.map((d) => d.state),
      objects: this.world.objects.map((o) => ({ user: o.user, dirt: o.dirt, broken: o.broken })),
      characters: structuredClone(this.characters),
    };
  }

  /** Adds an event to the log. */
  record(kind: EventKind, c: Character, text: string, detail: { door?: number; object?: number }): void {
    const event: SimEvent = { tick: this.tick, kind, character: c.id, text };
    if (detail.door !== undefined) event.door = detail.door;
    if (detail.object !== undefined) event.object = detail.object;
    this.events.push(event);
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
        // The character always obeys (section 9.3): whatever they were doing stops.
        endTask(this, c, false);
        if (offered.blocked !== null || !startTask(this, c, object, action, true, 'the Voice said so')) {
          const reason =
            offered.blocked !== null
              ? `${the(object.type.name)} is ${offered.blocked}`
              : object.user !== null && object.user !== c.id
                ? `${the(object.type.name)} is taken`
                : 'there is no way there';
          this.record('refused', c, `${c.name} cannot ${lowerFirst(fill(action.label, object.type.name))}: ${reason}.`, {
            object: object.index,
          });
        }
        break;
      }
      case 'walk-to-tile': {
        const c = this.characters[command.character];
        if (!c) break;
        endTask(this, c, false);
        c.wandering = false;
        if (startWalk(this.world, c, [command.target], null, this.walkEmit)) c.linger = LINGER_TICKS;
        break;
      }
      case 'walk-to-object': {
        const c = this.characters[command.character];
        const object = this.world.objects[command.object];
        if (!c || !object) break;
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
