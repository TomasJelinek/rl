import * as THREE from 'three';
import { DIR_VECTORS, OPPOSITE, type Dir, type Door, type FloorType, type Stair } from '../sim/world/types.ts';
import type { World } from '../sim/world/world.ts';
import { box, mat } from './build.ts';
import { buildFurniture } from './furniture.ts';
import { DOOR, DOOR_FRAME, FENCE, STAIRS, WALL } from './palette.ts';
import { floorTexture, plasterTexture } from './textures.ts';
import { fadedMaterial, mutedMaterial } from './see-through.ts';

/** Height of one storey, in tiles. */
export const LEVEL_HEIGHT = 2.6;
const WALL_FULL = 2.3;
/** "Walls facing the camera are cut down to knee height" (docs/design.md section 2). */
const WALL_CUT = 0.42;
const WALL_THICK = 0.14;
const FENCE_HEIGHT = 0.55;
const DOOR_FULL = 1.9;
const DOOR_CUT = 0.8;
const DOOR_SWING = 1.45;
/** While peeking: the floor underneath is drawn first, then what is left of the floor on screen. */
const UNDER_ORDER = 1;
const FADED_ORDER = 2;

/** The turn of a model whose front faces this way. Models are built facing south (+z). */
export const FACING_ANGLE: Record<Dir, number> = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };

interface EdgePiece {
  level: number;
  /** 'v': the edge runs north-south and faces east-west. 'h': the other way. */
  axis: 'v' | 'h';
  key: string;
  /** Whether the tile on the west/north side, and on the east/south side, is indoors. */
  indoorNeg: boolean;
  indoorPos: boolean;
}

interface WallPiece extends EdgePiece {
  mesh: THREE.Mesh;
}

interface DoorPiece extends EdgePiece {
  door: Door;
  pivot: THREE.Group;
  leaf: THREE.Mesh;
  lintel: THREE.Mesh;
  /** 0 closed .. 1 open; eased towards the door's state. */
  amount: number;
}

interface LevelModel {
  group: THREE.Group;
  furniture: THREE.Group;
}

export class HouseModel {
  readonly root = new THREE.Group();
  readonly levels = new Map<number, LevelModel>();
  /** Each piece of furniture, by the index of its object. */
  private readonly models = new Map<number, THREE.Object3D>();
  private readonly walls: WallPiece[] = [];
  private readonly doors: DoorPiece[] = [];
  private readonly stairs: { group: THREE.Group; stair: Stair }[] = [];
  private readonly wallMounted: { group: THREE.Group; key: string }[] = [];
  private readonly cut = new Map<string, boolean>();
  private readonly world: World;
  /** The level on screen. */
  private shown = 0;
  /** How far the level on screen has faded to show the one below: 0 not at all .. 1 fully. */
  private peekAmount = 0;
  /** The levels whose meshes wear their see-through materials just now, or null. */
  private fadedLevel: number | null = null;

  constructor(world: World) {
    this.world = world;
    for (const level of world.levels) {
      const group = new THREE.Group();
      group.position.y = level * LEVEL_HEIGHT;
      const furniture = new THREE.Group();
      group.add(furniture);
      this.levels.set(level, { group, furniture });
      this.root.add(group);
      group.add(this.buildFloor(level));
      this.buildEdges(level, group);
    }
    this.buildFurniture();
    for (const stair of world.stairs) {
      const group = buildStairs(stair);
      this.stairs.push({ group, stair });
      this.root.add(group);
    }
  }

  /** Shows one level; stairs show on both levels they join. */
  showLevel(level: number): void {
    this.shown = level;
    this.peek(this.peekAmount);
  }

  /**
   * Peeking (docs/design.md section 2): fades the level on screen and draws the
   * one below it underneath, in muted tones. 0 is the plain view, 1 fully faded.
   * Meshes change materials only when peeking starts and stops; in between only
   * the opacity of the see-through materials moves.
   */
  peek(amount: number): void {
    const below = this.shown - 1;
    const faded = amount > 0 && this.levels.has(below) ? this.shown : null;
    if (faded !== this.fadedLevel) {
      if (this.fadedLevel !== null) {
        this.restore(this.fadedLevel);
        this.restore(this.fadedLevel - 1);
      }
      if (faded !== null) {
        this.dress(faded, fadedMaterial, FADED_ORDER, false);
        this.dress(below, mutedMaterial, UNDER_ORDER, true);
      }
      this.fadedLevel = faded;
    }
    this.peekAmount = amount;
    if (faded !== null) {
      fadedMaterial.setAmount(amount);
      mutedMaterial.setAmount(amount);
    }
    for (const [l, model] of this.levels) model.group.visible = l === this.shown || (faded !== null && l === below);
    for (const s of this.stairs) {
      const joins = (l: number): boolean => s.stair.lower === l || s.stair.upper === l;
      s.group.visible = joins(this.shown) || (faded !== null && joins(below));
    }
  }

  /** Puts every mesh of a level into its see-through material, remembering the real one. */
  private dress(level: number, variant: { of(material: THREE.Material): THREE.Material }, order: number, shadows: boolean): void {
    const cache = new Map<THREE.Material[], THREE.Material[]>();
    this.levels.get(level)!.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.userData.solid = mesh.material;
      mesh.userData.cast = mesh.castShadow;
      if (Array.isArray(mesh.material)) {
        // Walls share one list of materials; so do their see-through copies.
        let list = cache.get(mesh.material);
        if (!list) {
          list = mesh.material.map((m) => variant.of(m));
          cache.set(mesh.material, list);
        }
        mesh.material = list;
      } else mesh.material = variant.of(mesh.material);
      mesh.renderOrder = order;
      // A faded floor must not throw the shadows of its walls onto the floor below.
      if (!shadows) mesh.castShadow = false;
    });
  }

  private restore(level: number): void {
    this.levels.get(level)?.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.solid === undefined) return;
      mesh.material = mesh.userData.solid as THREE.Material | THREE.Material[];
      mesh.castShadow = mesh.userData.cast as boolean;
      mesh.renderOrder = 0;
      mesh.userData.solid = undefined;
    });
  }

  /**
   * Cuts down the walls that would hide a room from this camera corner.
   * Corner 0 looks from the south-east, 1 north-east, 2 north-west, 3 south-west.
   */
  cutWallsFor(corner: number): void {
    const angle = Math.PI / 4 + (corner * Math.PI) / 2;
    const camX = Math.sin(angle) > 0;
    const camZ = Math.cos(angle) > 0;
    const isCut = (p: EdgePiece): boolean => {
      const cameraOnPositiveSide = p.axis === 'v' ? camX : camZ;
      // The tile behind the wall, seen from the camera. If it is indoors, the wall is in the way.
      return cameraOnPositiveSide ? p.indoorNeg : p.indoorPos;
    };
    this.cut.clear();
    for (const wall of this.walls) {
      const cut = isCut(wall);
      this.cut.set(wall.key, cut);
      const h = cut ? WALL_CUT : WALL_FULL;
      wall.mesh.scale.y = h;
      wall.mesh.position.y = h / 2;
    }
    for (const d of this.doors) {
      const cut = isCut(d);
      const h = cut ? DOOR_CUT : DOOR_FULL;
      d.leaf.scale.y = h;
      d.leaf.position.y = h / 2;
      d.lintel.visible = !cut;
    }
    for (const item of this.wallMounted) item.group.visible = this.cut.get(item.key) === false;
  }

  /** Shows or hides one piece of furniture: something the Voice has put out of sight. */
  setShown(index: number, shown: boolean): void {
    const model = this.models.get(index);
    if (model && model.visible !== shown) model.visible = shown;
  }

  /** Swings door leaves towards their open or closed position. */
  update(dtSeconds: number): void {
    for (const d of this.doors) {
      const target = d.door.state === 'open' ? 1 : 0;
      if (d.amount === target) continue;
      const step = dtSeconds * 6;
      d.amount = target > d.amount ? Math.min(target, d.amount + step) : Math.max(target, d.amount - step);
      d.pivot.rotation.y = (d.axis === 'v' ? -Math.PI / 2 : 0) + d.amount * DOOR_SWING;
    }
  }

  // -------------------------------------------------------------------------

  /** One textured mesh per floor type. UVs are in tiles, so textures repeat seamlessly. */
  private buildFloor(level: number): THREE.Group {
    const world = this.world;
    const byType = new Map<FloorType, { positions: number[]; uvs: number[] }>();
    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) {
        const floor = world.floorAtTile(level, x, y);
        if (!floor || world.isHole(level, x, y)) continue;
        let part = byType.get(floor);
        if (!part) {
          part = { positions: [], uvs: [] };
          byType.set(floor, part);
        }
        // Two triangles, facing up.
        part.positions.push(x, 0, y, x, 0, y + 1, x + 1, 0, y + 1, x, 0, y, x + 1, 0, y + 1, x + 1, 0, y);
        part.uvs.push(x, y, x, y + 1, x + 1, y + 1, x, y, x + 1, y + 1, x + 1, y);
      }
    }
    const group = new THREE.Group();
    for (const [floor, part] of byType) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(part.uvs, 2));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: floorTexture(floor) }));
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  private buildEdges(level: number, group: THREE.Group): void {
    const world = this.world;
    const indoor = (x: number, y: number): boolean => {
      const room = world.roomAtTile(level, x, y);
      return room !== null && !room.outdoor;
    };
    const wallColor = level < 0 ? 0xa9a294 : WALL;
    const wallMaterials = sideAndTop(wallColor, level < 0 ? 0x6f6a60 : 0x8a7a66, true);
    const fenceMaterials = sideAndTop(FENCE, 0x6a4f36);

    const add = (axis: 'v' | 'h', a: number, b: number): void => {
      // 'v': the edge west of tile (a, b). 'h': the edge north of tile (a, b).
      const e = axis === 'v' ? world.edge(level, a, b, 'W') : world.edge(level, a, b, 'N');
      if (e.kind === 'open') return;
      const piece: EdgePiece = {
        level,
        axis,
        key: edgeKey(level, axis, a, b),
        indoorNeg: axis === 'v' ? indoor(a - 1, b) : indoor(a, b - 1),
        indoorPos: indoor(a, b),
      };
      const cx = axis === 'v' ? a : a + 0.5;
      const cz = axis === 'v' ? b + 0.5 : b;

      if (e.kind === 'door' && e.door) {
        const pivot = new THREE.Group();
        pivot.position.set(axis === 'v' ? a : a + 0.06, 0, axis === 'v' ? b + 0.06 : b);
        pivot.rotation.y = axis === 'v' ? -Math.PI / 2 : 0;
        const leaf = new THREE.Mesh(BOX, mat(DOOR));
        leaf.scale.set(0.88, DOOR_FULL, 0.07);
        leaf.position.set(0.44, DOOR_FULL / 2, 0);
        leaf.castShadow = true;
        pivot.add(leaf);
        box(pivot, 0xcaa24a, 0.05, 0.05, 0.12, 0.78, 0.5, 0);
        const lintel = new THREE.Mesh(BOX, mat(DOOR_FRAME));
        const lintelHeight = WALL_FULL - DOOR_FULL;
        lintel.scale.set(axis === 'v' ? WALL_THICK : 1, lintelHeight, axis === 'v' ? 1 : WALL_THICK);
        lintel.position.set(cx, DOOR_FULL + lintelHeight / 2, cz);
        group.add(pivot, lintel);
        const amount = e.door.state === 'open' ? 1 : 0;
        pivot.rotation.y += amount * DOOR_SWING;
        this.doors.push({ ...piece, door: e.door, pivot, leaf, lintel, amount });
        return;
      }

      const fence = e.kind === 'fence';
      const thick = fence ? 0.07 : WALL_THICK;
      const mesh = new THREE.Mesh(BOX, fence ? fenceMaterials : wallMaterials);
      const height = fence ? FENCE_HEIGHT : WALL_FULL;
      mesh.scale.set(axis === 'v' ? thick : 1 + thick, height, axis === 'v' ? 1 + thick : thick);
      mesh.position.set(cx, height / 2, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      // Fences keep their height; walls are cut to suit the camera.
      if (!fence) this.walls.push({ ...piece, mesh });
    };

    for (let y = 0; y < world.height; y++) for (let xe = 0; xe <= world.width; xe++) add('v', xe, y);
    for (let ye = 0; ye <= world.height; ye++) for (let x = 0; x < world.width; x++) add('h', x, ye);
  }

  private buildFurniture(): void {
    for (const obj of this.world.objects) {
      const model = buildFurniture(obj.type.id, obj.w, obj.h);
      model.position.set(obj.x + obj.w / 2, 0, obj.y + obj.h / 2);
      model.rotation.y = FACING_ANGLE[obj.facing];
      model.userData.objectIndex = obj.index;
      this.models.set(obj.index, model);
      this.levels.get(obj.level)!.furniture.add(model);
      if (obj.type.wallMounted) {
        // It hangs on the wall behind it, and hides when that wall is cut down.
        const back = OPPOSITE[obj.facing];
        const v = DIR_VECTORS[back];
        const key =
          back === 'W' || back === 'E'
            ? edgeKey(obj.level, 'v', obj.x + Math.max(0, v.dx), obj.y)
            : edgeKey(obj.level, 'h', obj.x, obj.y + Math.max(0, v.dy));
        this.wallMounted.push({ group: model, key });
      }
    }
  }
}

const BOX = new THREE.BoxGeometry(1, 1, 1);

function edgeKey(level: number, axis: 'v' | 'h', a: number, b: number): string {
  return `${level}:${axis}:${a}:${b}`;
}

/** Box materials with a darker top face, so cut walls read as a floor plan. */
function sideAndTop(side: number, top: number, plaster = false): THREE.Material[] {
  const s = plaster ? new THREE.MeshLambertMaterial({ color: side, map: plasterTexture() }) : mat(side);
  const t = mat(top);
  return [s, s, t, t, s, s];
}

/** Steps rising from the foot tile to the head tile. */
function buildStairs(stair: Stair): THREE.Group {
  const group = new THREE.Group();
  const v = DIR_VECTORS[stair.dir];
  const steps = stair.length * 3;
  const depth = stair.length / steps;
  const alongX = v.dx !== 0;
  const baseY = stair.lower * LEVEL_HEIGHT;
  // The flight starts at the edge between the foot tile and the first stair tile.
  const startX = stair.foot.x + 0.5 + v.dx * 0.5;
  const startZ = stair.foot.y + 0.5 + v.dy * 0.5;
  for (let i = 0; i < steps; i++) {
    const along = (i + 0.5) * depth;
    const top = ((i + 1) / steps) * LEVEL_HEIGHT;
    box(
      group,
      i % 2 === 0 ? STAIRS : 0x8f6238,
      alongX ? depth : 0.9,
      top,
      alongX ? 0.9 : depth,
      startX + v.dx * along,
      baseY,
      startZ + v.dy * along,
    );
  }
  return group;
}
