import {
  ALL_DIRS,
  DIR_VECTORS,
  type Dir,
  type Door,
  type EdgeKind,
  type EdgeRef,
  type FloorType,
  type MapData,
  type ObjectTypeDef,
  type Room,
  type Stair,
  type TilePos,
  type WorldObject,
} from './types.ts';

const EDGE_OPEN = 0;
const EDGE_WALL = 1;
const EDGE_FENCE = 2;
const EDGE_DOOR = 3;
const EDGE_KINDS: readonly EdgeKind[] = ['open', 'wall', 'fence', 'door'];

/** Walking over a chair or toys is allowed but avoided. */
const FREE_OBJECT_COST = 1.5;
/** Stairs cost this many flat tiles per tile of travel (section 6.4). */
const STAIR_COST_PER_TILE = 2;

export interface StairLink {
  stair: Stair;
  to: TilePos;
  cost: number;
}

/**
 * The built map: rooms, walls on tile edges, doors, stairs and objects.
 * Everything is checked here, so bad data fails when the map loads.
 */
export class World {
  readonly map: MapData;
  readonly width: number;
  readonly height: number;
  /** Level numbers, lowest first. */
  readonly levels: number[];
  readonly rooms: Room[] = [];
  readonly doors: Door[] = [];
  readonly stairs: Stair[] = [];
  readonly objects: WorldObject[] = [];

  private readonly levelIndex = new Map<number, number>();
  private readonly roomAt: Int16Array[] = [];
  private readonly floorAt: FloorType[][] = [];
  /** Vertical edges: index y * (width + 1) + xe is the edge west of tile (xe, y). */
  private readonly vEdge: Uint8Array[] = [];
  private readonly vDoor: Int16Array[] = [];
  /** Horizontal edges: index ye * width + x is the edge north of tile (x, ye). */
  private readonly hEdge: Uint8Array[] = [];
  private readonly hDoor: Int16Array[] = [];
  private readonly blocked: Uint8Array[] = [];
  private readonly hole: Uint8Array[] = [];
  private readonly extraCost: Float32Array[] = [];
  private readonly objectAt: Int16Array[] = [];
  private readonly links = new Map<number, StairLink[]>();

  constructor(map: MapData, objectTypes: readonly ObjectTypeDef[]) {
    this.map = map;
    this.width = map.width;
    this.height = map.height;
    if (!(this.width > 0 && this.height > 0)) this.fail('width and height must be positive');

    this.levels = map.levels.map((l) => l.level).sort((a, b) => a - b);
    if (this.levels.length === 0) this.fail('no levels');
    this.levels.forEach((level, i) => {
      if (this.levelIndex.has(level)) this.fail(`level ${level} is listed twice`);
      this.levelIndex.set(level, i);
      const n = this.width * this.height;
      this.roomAt.push(new Int16Array(n).fill(-1));
      this.floorAt.push(new Array<FloorType>(n).fill('concrete'));
      this.vEdge.push(new Uint8Array((this.width + 1) * this.height));
      this.vDoor.push(new Int16Array((this.width + 1) * this.height).fill(-1));
      this.hEdge.push(new Uint8Array(this.width * (this.height + 1)));
      this.hDoor.push(new Int16Array(this.width * (this.height + 1)).fill(-1));
      this.blocked.push(new Uint8Array(n));
      this.hole.push(new Uint8Array(n));
      this.extraCost.push(new Float32Array(n));
      this.objectAt.push(new Int16Array(n).fill(-1));
    });

    this.buildRooms();
    this.buildStairs();
    this.buildWalls();
    this.buildOpenings();
    this.buildDoors();
    this.buildObjects(objectTypes);
    this.checkDoorsAreClear();
    if (!this.isWalkable(map.spawn.level, map.spawn.x, map.spawn.y)) {
      this.fail('the spawn tile is not walkable');
    }
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  get nodeCount(): number {
    return this.levels.length * this.width * this.height;
  }

  hasLevel(level: number): boolean {
    return this.levelIndex.has(level);
  }

  levelName(level: number): string {
    return this.map.levels.find((l) => l.level === level)?.name ?? `Level ${level}`;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  nodeId(pos: TilePos): number {
    return (this.li(pos.level) * this.height + pos.y) * this.width + pos.x;
  }

  posOf(id: number): TilePos {
    const x = id % this.width;
    const rest = (id - x) / this.width;
    const y = rest % this.height;
    const li = (rest - y) / this.height;
    return { level: this.levels[li]!, x, y };
  }

  roomAtTile(level: number, x: number, y: number): Room | null {
    if (!this.hasLevel(level) || !this.inBounds(x, y)) return null;
    const r = this.roomAt[this.li(level)]![y * this.width + x]!;
    return r < 0 ? null : this.rooms[r]!;
  }

  /** The room an object stands in. */
  roomOf(object: WorldObject): Room | null {
    return this.roomAtTile(object.level, object.x, object.y);
  }

  /** The objects that stand in a room. */
  objectsIn(room: Room): readonly WorldObject[] {
    if (!this.byRoom) {
      this.byRoom = this.rooms.map(() => []);
      for (const object of this.objects) {
        const r = this.roomOf(object);
        if (r) this.byRoom[r.index]!.push(object);
      }
    }
    return this.byRoom[room.index]!;
  }
  private byRoom: WorldObject[][] | null = null;

  roomById(id: string): Room | null {
    return this.rooms.find((r) => r.id === id) ?? null;
  }

  /** The doors that lead into a room. */
  doorsOf(room: Room): Door[] {
    return this.doors.filter(
      (d) => this.roomAtTile(d.a.level, d.a.x, d.a.y) === room || this.roomAtTile(d.b.level, d.b.x, d.b.y) === room,
    );
  }

  /** The tile just outside a room at one of its doors, and the one just inside. */
  doorTiles(room: Room, door: Door): { inside: TilePos; outside: TilePos } {
    const aInside = this.roomAtTile(door.a.level, door.a.x, door.a.y) === room;
    return aInside ? { inside: door.a, outside: door.b } : { inside: door.b, outside: door.a };
  }

  private readonly roomTiles = new Map<string, TilePos[]>();
  /** The tiles of a room that can be stood on, optionally only those with one kind of floor. */
  walkableTilesIn(room: Room, floor?: FloorType): TilePos[] {
    const key = `${room.index}:${floor ?? ''}`;
    let tiles = this.roomTiles.get(key);
    if (!tiles) {
      tiles = [];
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          if (this.roomAtTile(room.level, x, y) !== room || !this.isWalkable(room.level, x, y)) continue;
          if (floor && this.floorAtTile(room.level, x, y) !== floor) continue;
          tiles.push({ level: room.level, x, y });
        }
      }
      this.roomTiles.set(key, tiles);
    }
    return tiles;
  }

  floorAtTile(level: number, x: number, y: number): FloorType | null {
    if (!this.roomAtTile(level, x, y)) return null;
    return this.floorAt[this.li(level)]![y * this.width + x]!;
  }

  /** A hole in the floor where a staircase comes up from the level below. */
  isHole(level: number, x: number, y: number): boolean {
    if (!this.hasLevel(level) || !this.inBounds(x, y)) return false;
    return this.hole[this.li(level)]![y * this.width + x] === 1;
  }

  objectAtTile(level: number, x: number, y: number): WorldObject | null {
    if (!this.hasLevel(level) || !this.inBounds(x, y)) return null;
    const o = this.objectAt[this.li(level)]![y * this.width + x]!;
    return o < 0 ? null : this.objects[o]!;
  }

  isWalkable(level: number, x: number, y: number): boolean {
    if (!this.hasLevel(level) || !this.inBounds(x, y)) return false;
    const li = this.li(level);
    const i = y * this.width + x;
    return this.roomAt[li]![i]! >= 0 && this.blocked[li]![i] === 0;
  }

  /** Extra path cost for stepping on this tile. */
  tileCost(level: number, x: number, y: number): number {
    return this.extraCost[this.li(level)]![y * this.width + x]!;
  }

  /** What stands on one edge of a tile. Tiles outside the map have open edges. */
  edge(level: number, x: number, y: number, side: Dir): { kind: EdgeKind; door: Door | null } {
    const at = this.edgeIndex(level, x, y, side);
    if (!at) return { kind: 'open', door: null };
    const kind = EDGE_KINDS[at.kinds[at.i]!]!;
    const d = at.doors[at.i]!;
    return { kind, door: d < 0 ? null : this.doors[d]! };
  }

  /**
   * A step to the next tile in a straight direction.
   * Returns 'blocked', 'open', or the door that stands in the way.
   */
  step(level: number, x: number, y: number, side: Dir): 'blocked' | 'open' | Door {
    const v = DIR_VECTORS[side];
    if (!this.isWalkable(level, x + v.dx, y + v.dy)) return 'blocked';
    const e = this.edge(level, x, y, side);
    if (e.kind === 'open') return 'open';
    if (e.kind === 'door' && e.door) return e.door;
    return 'blocked';
  }

  /**
   * A diagonal step. Corners are never cut: both tiles beside the diagonal
   * must be free, and none of the four edges may hold a wall or a door.
   */
  diagonalOpen(level: number, x: number, y: number, dx: number, dy: number): boolean {
    const sx: Dir = dx > 0 ? 'E' : 'W';
    const sy: Dir = dy > 0 ? 'S' : 'N';
    return (
      this.isWalkable(level, x + dx, y + dy) &&
      this.step(level, x, y, sx) === 'open' &&
      this.step(level, x, y, sy) === 'open' &&
      this.step(level, x + dx, y, sy) === 'open' &&
      this.step(level, x, y + dy, sx) === 'open'
    );
  }

  /** Stairs that can be taken from this tile. */
  stairLinksFrom(pos: TilePos): readonly StairLink[] {
    return this.links.get(this.nodeId(pos)) ?? NO_LINKS;
  }

  /**
   * True if a character can walk in a straight line between two tile centres
   * on one level without touching a wall, a door or furniture. Things that
   * can be walked over (chairs, toys) are in the way too, unless the line ends on one.
   */
  lineOfSight(level: number, ax: number, ay: number, bx: number, by: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len === 0) return true;
    // Three parallel rays, so the line has the width of a body.
    const nx = (-dy / len) * BODY_HALF_WIDTH;
    const ny = (dx / len) * BODY_HALF_WIDTH;
    for (const k of [-1, 0, 1]) {
      const ox = 0.5 + nx * k;
      const oy = 0.5 + ny * k;
      if (!this.rayClear(level, ax + ox, ay + oy, bx + ox, by + oy, bx, by)) return false;
    }
    return true;
  }

  /**
   * True if someone at one point can see someone at another on the same level.
   * Unlike a walking line, only walls and shut doors are in the way: people see
   * over furniture and fences, and from a seat or a bed as well as from the floor.
   */
  sees(level: number, ax: number, ay: number, bx: number, by: number): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / RAY_STEP));
    let cx = Math.floor(ax);
    let cy = Math.floor(ay);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const tx = Math.floor(ax + (bx - ax) * t);
      const ty = Math.floor(ay + (by - ay) * t);
      if (tx === cx && ty === cy) continue;
      const dx = tx - cx;
      const dy = ty - cy;
      if (dx !== 0 && dy !== 0) {
        // Through a corner: both ways round it must be clear.
        const sx: Dir = dx > 0 ? 'E' : 'W';
        const sy: Dir = dy > 0 ? 'S' : 'N';
        if (this.hidden(level, cx, cy, sx) || this.hidden(level, cx, cy, sy)) return false;
        if (this.hidden(level, cx + dx, cy, sy) || this.hidden(level, cx, cy + dy, sx)) return false;
      } else {
        const side: Dir = dx > 0 ? 'E' : dx < 0 ? 'W' : dy > 0 ? 'S' : 'N';
        if (this.hidden(level, cx, cy, side)) return false;
      }
      cx = tx;
      cy = ty;
    }
    return true;
  }

  /** Whether nothing can be seen through this edge of a tile. */
  private hidden(level: number, x: number, y: number, side: Dir): boolean {
    const e = this.edge(level, x, y, side);
    if (e.kind === 'wall') return true;
    return e.kind === 'door' && e.door !== null && e.door.state !== 'open';
  }

  // -------------------------------------------------------------------------
  // Building
  // -------------------------------------------------------------------------

  private buildRooms(): void {
    const ids = new Set<string>();
    for (const data of this.map.rooms) {
      if (ids.has(data.id)) this.fail(`room id "${data.id}" is used twice`);
      ids.add(data.id);
      if (!this.hasLevel(data.level)) this.fail(`room "${data.id}" is on unknown level ${data.level}`);
      const room: Room = {
        index: this.rooms.length,
        id: data.id,
        name: data.name,
        level: data.level,
        floor: data.floor,
        outdoor: data.outdoor ?? false,
        access: data.access ?? 'household',
        bathroom: data.bathroom ?? false,
        owners: data.owners ?? [],
        user: null,
        queue: [],
      };
      this.rooms.push(room);
      const li = this.li(data.level);
      for (const rect of data.rects) {
        this.forRect(rect, `room "${data.id}"`, (x, y) => {
          this.roomAt[li]![y * this.width + x] = room.index;
          this.floorAt[li]![y * this.width + x] = data.floor;
        });
      }
    }
    // Patches go on after all rooms, and only where their own room still is.
    for (const data of this.map.rooms) {
      const room = this.rooms.find((r) => r.id === data.id)!;
      const li = this.li(data.level);
      for (const patch of data.patches ?? []) {
        for (const rect of patch.rects) {
          this.forRect(rect, `patch in room "${data.id}"`, (x, y) => {
            const i = y * this.width + x;
            if (this.roomAt[li]![i] === room.index) this.floorAt[li]![i] = patch.floor;
          });
        }
      }
    }
  }

  private buildStairs(): void {
    for (const data of this.map.stairs) {
      const upper = data.lower + 1;
      if (!this.hasLevel(data.lower) || !this.hasLevel(upper)) {
        this.fail(`stairs "${data.id}" join levels that do not exist`);
      }
      if (data.length < 1) this.fail(`stairs "${data.id}" need a length of at least 1`);
      const v = DIR_VECTORS[data.dir];
      const foot: TilePos = { level: data.lower, x: data.x, y: data.y };
      const head: TilePos = {
        level: upper,
        x: data.x + v.dx * (data.length + 1),
        y: data.y + v.dy * (data.length + 1),
      };
      const run: { x: number; y: number }[] = [];
      for (let i = 1; i <= data.length; i++) run.push({ x: data.x + v.dx * i, y: data.y + v.dy * i });

      if (!this.roomAtTile(foot.level, foot.x, foot.y)) this.fail(`stairs "${data.id}": the foot is not in a room`);
      if (!this.roomAtTile(head.level, head.x, head.y)) this.fail(`stairs "${data.id}": the head is not in a room`);

      const stair: Stair = {
        index: this.stairs.length,
        id: data.id,
        lower: data.lower,
        upper,
        dir: data.dir,
        length: data.length,
        foot,
        head,
        run,
      };
      this.stairs.push(stair);

      for (const t of run) {
        if (!this.inBounds(t.x, t.y)) this.fail(`stairs "${data.id}" leave the map`);
        if (!this.roomAtTile(data.lower, t.x, t.y)) {
          this.fail(`stairs "${data.id}": the staircase is not inside a room on the lower level`);
        }
        const i = t.y * this.width + t.x;
        for (const level of [data.lower, upper]) {
          if (this.blocked[this.li(level)]![i]) this.fail(`stairs "${data.id}" overlap other stairs`);
          this.blocked[this.li(level)]![i] = 1;
        }
        this.hole[this.li(upper)]![i] = 1;
      }

      const cost = (data.length + 1) * STAIR_COST_PER_TILE;
      this.addLink(foot, { stair, to: head, cost });
      this.addLink(head, { stair, to: foot, cost });
    }
    for (const stair of this.stairs) {
      for (const end of [stair.foot, stair.head]) {
        if (!this.isWalkable(end.level, end.x, end.y)) {
          this.fail(`stairs "${stair.id}": an end is blocked by other stairs`);
        }
      }
    }
  }

  private addLink(from: TilePos, link: StairLink): void {
    const id = this.nodeId(from);
    const list = this.links.get(id);
    if (list) list.push(link);
    else this.links.set(id, [link]);
  }

  private buildWalls(): void {
    for (const level of this.levels) {
      const li = this.li(level);
      for (let y = 0; y < this.height; y++) {
        for (let xe = 0; xe <= this.width; xe++) {
          const kind = this.wallBetween(this.roomAtTile(level, xe - 1, y), this.roomAtTile(level, xe, y));
          this.vEdge[li]![y * (this.width + 1) + xe] = kind;
        }
      }
      for (let ye = 0; ye <= this.height; ye++) {
        for (let x = 0; x < this.width; x++) {
          const kind = this.wallBetween(this.roomAtTile(level, x, ye - 1), this.roomAtTile(level, x, ye));
          this.hEdge[li]![ye * this.width + x] = kind;
        }
      }
    }
    // A staircase passes through the wall line at both ends.
    for (const stair of this.stairs) {
      const first = stair.run[0]!;
      const last = stair.run[stair.run.length - 1]!;
      this.setEdge({ level: stair.lower, x: first.x, y: first.y, side: opposite(stair.dir) }, EDGE_OPEN, -1);
      this.setEdge({ level: stair.upper, x: last.x, y: last.y, side: stair.dir }, EDGE_OPEN, -1);
    }
  }

  private wallBetween(a: Room | null, b: Room | null): number {
    if (a === b) return EDGE_OPEN;
    if (!a || !b) return (a ?? b)!.outdoor ? EDGE_FENCE : EDGE_WALL;
    return a.outdoor && b.outdoor ? EDGE_OPEN : EDGE_WALL;
  }

  private buildOpenings(): void {
    for (const ref of this.map.openings) {
      const what = `opening at level ${ref.level} (${ref.x}, ${ref.y}) ${ref.side}`;
      this.requireWall(ref, what);
      this.setEdge(ref, EDGE_OPEN, -1);
    }
  }

  private buildDoors(): void {
    const ids = new Set<string>();
    for (const data of this.map.doors) {
      if (ids.has(data.id)) this.fail(`door id "${data.id}" is used twice`);
      ids.add(data.id);
      this.requireWall(data, `door "${data.id}"`);
      const v = DIR_VECTORS[data.side];
      const door: Door = {
        index: this.doors.length,
        id: data.id,
        name: data.name,
        level: data.level,
        x: data.x,
        y: data.y,
        side: data.side,
        state: data.state ?? 'closed',
        lockedBy: null,
        lock: data.lock ?? null,
        a: { level: data.level, x: data.x, y: data.y },
        b: { level: data.level, x: data.x + v.dx, y: data.y + v.dy },
      };
      if (!this.roomAtTile(door.a.level, door.a.x, door.a.y) || !this.roomAtTile(door.b.level, door.b.x, door.b.y)) {
        this.fail(`door "${data.id}" must have a room on both sides`);
      }
      this.doors.push(door);
      this.setEdge(data, EDGE_DOOR, door.index);
    }
  }

  private buildObjects(objectTypes: readonly ObjectTypeDef[]): void {
    const types = new Map<string, ObjectTypeDef>();
    for (const t of objectTypes) {
      if (types.has(t.id)) this.fail(`object type "${t.id}" is defined twice`);
      types.set(t.id, t);
    }
    for (const data of this.map.objects) {
      const type = types.get(data.type);
      const what = `object "${data.type}" at level ${data.level} (${data.x}, ${data.y})`;
      if (!type) this.fail(`${what}: unknown object type`);
      if (!this.hasLevel(data.level)) this.fail(`${what}: unknown level`);
      const sideways = data.facing === 'E' || data.facing === 'W';
      const obj: WorldObject = {
        index: this.objects.length,
        type: type!,
        level: data.level,
        x: data.x,
        y: data.y,
        w: sideways ? type!.h : type!.w,
        h: sideways ? type!.w : type!.h,
        facing: data.facing,
        useTiles: [],
        users: [],
        dirt: 0,
        broken: false,
        hidden: false,
        stock: type!.stock ?? 0,
        items: {},
      };
      const li = this.li(data.level);
      this.forRect(obj, what, (x, y) => {
        const i = y * this.width + x;
        if (this.roomAt[li]![i]! < 0) this.fail(`${what}: stands outside every room`);
        if (this.blocked[li]![i] || this.objectAt[li]![i]! >= 0) this.fail(`${what}: overlaps something else`);
        this.objectAt[li]![i] = obj.index;
        if (obj.type.walk === 'block') this.blocked[li]![i] = 1;
        else this.extraCost[li]![i] = FREE_OBJECT_COST;
      });
      this.objects.push(obj);
    }
    for (const obj of this.objects) {
      obj.useTiles = this.findUseTiles(obj);
      if (obj.useTiles.length === 0) {
        this.fail(`object "${obj.type.id}" at level ${obj.level} (${obj.x}, ${obj.y}) cannot be reached`);
      }
    }
  }

  private findUseTiles(obj: WorldObject): TilePos[] {
    if (obj.type.use === 'on') {
      const tiles: TilePos[] = [];
      for (let y = obj.y; y < obj.y + obj.h; y++) {
        for (let x = obj.x; x < obj.x + obj.w; x++) tiles.push({ level: obj.level, x, y });
      }
      return tiles;
    }
    const sides: readonly Dir[] = obj.type.use === 'front' ? [obj.facing] : ALL_DIRS;
    let tiles = this.tilesBeside(obj, sides);
    if (tiles.length === 0 && obj.type.use === 'front') tiles = this.tilesBeside(obj, ALL_DIRS);
    return tiles;
  }

  /** Walkable tiles touching the footprint on the given sides, with no wall between. */
  private tilesBeside(obj: WorldObject, sides: readonly Dir[]): TilePos[] {
    const tiles: TilePos[] = [];
    for (const side of sides) {
      const v = DIR_VECTORS[side];
      for (let y = obj.y; y < obj.y + obj.h; y++) {
        for (let x = obj.x; x < obj.x + obj.w; x++) {
          const nx = x + v.dx;
          const ny = y + v.dy;
          const insideFootprint = nx >= obj.x && nx < obj.x + obj.w && ny >= obj.y && ny < obj.y + obj.h;
          if (insideFootprint) continue;
          if (!this.isWalkable(obj.level, nx, ny)) continue;
          if (this.edge(obj.level, x, y, side).kind !== 'open') continue;
          tiles.push({ level: obj.level, x: nx, y: ny });
        }
      }
    }
    return tiles;
  }

  private checkDoorsAreClear(): void {
    for (const door of this.doors) {
      for (const t of [door.a, door.b]) {
        if (!this.isWalkable(t.level, t.x, t.y)) this.fail(`door "${door.id}" is blocked by an object or stairs`);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private li(level: number): number {
    const i = this.levelIndex.get(level);
    if (i === undefined) throw new Error(`Map "${this.map.id}": no level ${level}`);
    return i;
  }

  private edgeIndex(
    level: number,
    x: number,
    y: number,
    side: Dir,
  ): { kinds: Uint8Array; doors: Int16Array; i: number } | null {
    if (!this.hasLevel(level)) return null;
    const li = this.li(level);
    if (side === 'W' || side === 'E') {
      const xe = side === 'W' ? x : x + 1;
      if (y < 0 || y >= this.height || xe < 0 || xe > this.width) return null;
      return { kinds: this.vEdge[li]!, doors: this.vDoor[li]!, i: y * (this.width + 1) + xe };
    }
    const ye = side === 'N' ? y : y + 1;
    if (x < 0 || x >= this.width || ye < 0 || ye > this.height) return null;
    return { kinds: this.hEdge[li]!, doors: this.hDoor[li]!, i: ye * this.width + x };
  }

  private setEdge(ref: EdgeRef, kind: number, door: number): void {
    const at = this.edgeIndex(ref.level, ref.x, ref.y, ref.side);
    if (!at) this.fail(`edge at level ${ref.level} (${ref.x}, ${ref.y}) ${ref.side} is outside the map`);
    at!.kinds[at!.i] = kind;
    at!.doors[at!.i] = door;
  }

  private requireWall(ref: EdgeRef, what: string): void {
    const at = this.edgeIndex(ref.level, ref.x, ref.y, ref.side);
    if (!at) this.fail(`${what} is outside the map`);
    if (at!.kinds[at!.i] !== EDGE_WALL) this.fail(`${what} is not on a wall`);
  }

  private forRect(rect: { x: number; y: number; w: number; h: number }, what: string, fn: (x: number, y: number) => void): void {
    if (rect.w < 1 || rect.h < 1) this.fail(`${what}: empty rectangle`);
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > this.width || rect.y + rect.h > this.height) {
      this.fail(`${what}: leaves the map`);
    }
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) fn(x, y);
    }
  }

  private rayClear(level: number, ax: number, ay: number, bx: number, by: number, endX: number, endY: number): boolean {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / RAY_STEP);
    let cx = Math.floor(ax);
    let cy = Math.floor(ay);
    if (!this.isWalkable(level, cx, cy)) return false;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const tx = Math.floor(ax + (bx - ax) * t);
      const ty = Math.floor(ay + (by - ay) * t);
      if (tx === cx && ty === cy) continue;
      const dx = tx - cx;
      const dy = ty - cy;
      if (dx !== 0 && dy !== 0) {
        if (!this.diagonalOpen(level, cx, cy, dx, dy)) return false;
      } else {
        const side: Dir = dx > 0 ? 'E' : dx < 0 ? 'W' : dy > 0 ? 'S' : 'N';
        if (this.step(level, cx, cy, side) !== 'open') return false;
      }
      cx = tx;
      cy = ty;
      if (this.tileCost(level, cx, cy) > 0 && !(cx === endX && cy === endY)) return false;
    }
    return true;
  }

  private fail(message: string): never {
    throw new Error(`Map "${this.map.id}": ${message}`);
  }
}

const NO_LINKS: readonly StairLink[] = [];
const BODY_HALF_WIDTH = 0.3;
const RAY_STEP = 0.1;

function opposite(dir: Dir): Dir {
  return dir === 'N' ? 'S' : dir === 'S' ? 'N' : dir === 'E' ? 'W' : 'E';
}
