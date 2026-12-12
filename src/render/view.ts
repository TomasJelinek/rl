import * as THREE from 'three';
import type { Character } from '../sim/agent/character.ts';
import type { Sim } from '../sim/sim.ts';
import type { TilePos, WorldObject } from '../sim/world/types.ts';
import type { World } from '../sim/world/world.ts';
import { bubbleHeight, buildCharacter, buildMarker, poseCharacter, type CharacterModel, type Stance } from './character-model.ts';
import { FACING_ANGLE, HouseModel, LEVEL_HEIGHT } from './house.ts';
import { BACKGROUND, HOVER, PATH_LINE, SELECTED, TARGET } from './palette.ts';

/** The camera looks down at 30 degrees, which gives the classic 2:1 tile diamond. */
const ELEVATION = Math.PI / 6;
const CAMERA_DISTANCE = 80;
const MIN_ZOOM = 5;
const MAX_ZOOM = 40;

export interface Pick {
  tile: TilePos | null;
  object: WorldObject | null;
  /** The id of the character under the pointer, or null. */
  character: number | null;
}

interface CharacterView {
  model: CharacterModel;
  marker: THREE.Group;
  stance: Stance;
  /** 0 standing where the simulation says .. 1 settled on a piece of furniture. */
  on: number;
  /** Where on the furniture: x, height above the floor, z, and a turn of the body. */
  spot: { x: number; lift: number; z: number; turn: number };
}

/** Where a body rests on each kind of furniture: seat height, and how far forward of the middle. */
const SEATS: Record<string, { lift: number; forward?: number; lieTurn?: number }> = {
  chair: { lift: 0.48 },
  sofa: { lift: 0.56, forward: 0.05 },
  armchair: { lift: 0.56, forward: 0.05 },
  toilet: { lift: 0.41, forward: -0.06 },
  bench: { lift: 0.47 },
  bed: { lift: 0.56 },
  double_bed: { lift: 0.56 },
  // Head away from the taps.
  bathtub: { lift: 0.3, lieTurn: -Math.PI / 2 },
  shower: { lift: 0.08 },
  trampoline: { lift: 0.52 },
};

/**
 * Draws the world. It only reads the simulation; it never changes it.
 *
 * World units are tiles: tile (x, y) on level l spans x..x+1 and z = y..y+1
 * at height l * LEVEL_HEIGHT.
 */
export class GameView {
  readonly canvas: HTMLCanvasElement;
  /** The level on screen. */
  level: number;
  /** Camera corner 0..3: south-east, north-east, north-west, south-west. */
  corner = 0;
  /** Visible height of the view, in tiles. */
  zoom = 23;
  showPaths = true;
  /** The character the player has picked, or null. */
  selected: number | null = null;

  private readonly world: World;
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private readonly house: HouseModel;
  private readonly characters = new Map<number, CharacterView>();
  private readonly target = new THREE.Vector3();
  private azimuth = Math.PI / 4;
  private targetY = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly hoverBox: THREE.LineSegments;
  private readonly goalRing: THREE.Mesh;
  private readonly selectRing: THREE.Mesh;
  private readonly sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
  private readonly pathLine: THREE.Line;
  private readonly pathGeometry = new THREE.BufferGeometry();
  /** Room for the route's points; grows when a route is longer. */
  private pathPoints = new Float32Array(0);
  private seconds = 0;
  private readonly scratch = new THREE.Vector3();

  constructor(container: HTMLElement, world: World) {
    this.container = container;
    this.world = world;
    this.level = world.map.spawn.level;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(BACKGROUND);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    container.appendChild(this.canvas);

    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x6a5a4a, 1.9));
    // The sun casts soft shadows over the whole lot.
    const reach = Math.hypot(world.width, world.height) / 2 + 3;
    const shadow = this.sun.shadow;
    this.sun.castShadow = true;
    shadow.mapSize.set(2048, 2048);
    shadow.camera.left = -reach;
    shadow.camera.right = reach;
    shadow.camera.top = reach;
    shadow.camera.bottom = -reach;
    shadow.camera.near = 1;
    shadow.camera.far = 80;
    shadow.bias = -0.0015;
    shadow.normalBias = 0.09;
    this.scene.add(this.sun, this.sun.target);

    this.house = new HouseModel(world);
    this.scene.add(this.house.root);
    this.house.showLevel(this.level);
    this.house.cutWallsFor(this.corner);

    this.target.set(world.width / 2, this.level * LEVEL_HEIGHT, world.height / 2);
    this.targetY = this.target.y;
    this.placeSun();

    // Tile under the pointer.
    const outline = new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1));
    this.hoverBox = new THREE.LineSegments(outline, new THREE.LineBasicMaterial({ color: HOVER, depthTest: false }));
    this.hoverBox.rotation.x = -Math.PI / 2;
    this.hoverBox.visible = false;
    this.hoverBox.renderOrder = 5;
    this.scene.add(this.hoverBox);

    // Where the character is going.
    this.goalRing = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.4, 20),
      new THREE.MeshBasicMaterial({ color: TARGET, depthTest: false, transparent: true, opacity: 0.9 }),
    );
    this.goalRing.rotation.x = -Math.PI / 2;
    this.goalRing.visible = false;
    this.goalRing.renderOrder = 5;
    this.scene.add(this.goalRing);

    // Under the character the player has picked.
    this.selectRing = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.46, 28),
      new THREE.MeshBasicMaterial({ color: SELECTED, depthTest: false, transparent: true, opacity: 0.95 }),
    );
    this.selectRing.rotation.x = -Math.PI / 2;
    this.selectRing.visible = false;
    this.selectRing.renderOrder = 6;
    this.scene.add(this.selectRing);

    // The route overlay (a debug tool).
    this.pathLine = new THREE.Line(this.pathGeometry, new THREE.LineBasicMaterial({ color: PATH_LINE, depthTest: false }));
    this.pathLine.renderOrder = 6;
    this.pathLine.frustumCulled = false;
    this.scene.add(this.pathLine);

    this.resize();
  }

  // -------------------------------------------------------------------------
  // Camera and display controls
  // -------------------------------------------------------------------------

  /** Turns the camera a quarter turn. +1 is clockwise seen from above. */
  rotate(direction: 1 | -1): void {
    this.corner = (this.corner + direction + 4) % 4;
    this.house.cutWallsFor(this.corner);
  }

  zoomBy(factor: number): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
  }

  /** Moves the view by a fraction of the screen: right is +x, down is +y. */
  pan(right: number, down: number): void {
    const step = this.zoom;
    const a = this.azimuth;
    // Screen right and screen down, laid flat on the ground.
    this.target.x += (Math.cos(a) * right + Math.sin(a) * down * 2) * step;
    this.target.z += (-Math.sin(a) * right + Math.cos(a) * down * 2) * step;
    this.target.x = Math.min(this.world.width + 4, Math.max(-4, this.target.x));
    this.target.z = Math.min(this.world.height + 4, Math.max(-4, this.target.z));
  }

  setLevel(level: number): void {
    if (!this.world.hasLevel(level)) return;
    this.level = level;
    this.house.showLevel(level);
    this.targetY = level * LEVEL_HEIGHT;
    this.hoverBox.visible = false;
    this.placeSun();
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
  }

  /** The sun stands over the level on screen, to the south-west and high up. */
  private placeSun(): void {
    const y = this.level * LEVEL_HEIGHT;
    this.sun.target.position.set(this.world.width / 2, y, this.world.height / 2);
    this.sun.position.set(this.world.width / 2 - 11, y + 30, this.world.height / 2 + 8);
  }

  // -------------------------------------------------------------------------
  // Picking
  // -------------------------------------------------------------------------

  /** What is under a point of the page: an object, a tile, or nothing. */
  pick(clientX: number, clientY: number): Pick {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    // People first: they are small, and may be sitting on the furniture.
    let character: number | null = null;
    let nearest = Infinity;
    for (const [id, view] of this.characters) {
      if (!view.model.group.visible) continue;
      const hit = this.raycaster.intersectObject(view.model.pickShape, false)[0];
      if (hit && hit.distance < nearest) {
        nearest = hit.distance;
        character = id;
      }
    }
    if (character !== null) return { character, object: null, tile: null };

    const furniture = this.house.levels.get(this.level)!.furniture;
    const hits = this.raycaster.intersectObjects(furniture.children, true);
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node && node.userData.objectIndex === undefined) node = node.parent;
      if (node && node.visible) {
        const object = this.world.objects[node.userData.objectIndex as number]!;
        return { object, tile: object.useTiles[0] ?? null, character: null };
      }
    }

    // The floor of the level on screen.
    const ray = this.raycaster.ray;
    const floorY = this.level * LEVEL_HEIGHT;
    if (Math.abs(ray.direction.y) < 1e-6) return { tile: null, object: null, character: null };
    const t = (floorY - ray.origin.y) / ray.direction.y;
    const x = Math.floor(ray.origin.x + ray.direction.x * t);
    const y = Math.floor(ray.origin.z + ray.direction.z * t);
    if (!this.world.roomAtTile(this.level, x, y)) return { tile: null, object: null, character: null };
    return { tile: { level: this.level, x, y }, object: this.world.objectAtTile(this.level, x, y), character: null };
  }

  setHover(pick: Pick | null): void {
    const tile = pick?.tile ?? null;
    if (!tile || pick?.object) {
      this.hoverBox.visible = false;
      return;
    }
    this.hoverBox.visible = true;
    this.hoverBox.position.set(tile.x + 0.5, tile.level * LEVEL_HEIGHT + 0.03, tile.y + 0.5);
    const ok = this.world.isWalkable(tile.level, tile.x, tile.y);
    (this.hoverBox.material as THREE.LineBasicMaterial).color.setHex(ok ? HOVER : 0xd9534a);
  }

  /** Where a point of the world lands on the page, for bubbles and labels. */
  toScreen(x: number, height: number, y: number): { x: number; y: number } {
    const p = this.scratch.set(x, height, y).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  /** The point of the page just above a character's head, or null if they are on another level. */
  bubbleAnchor(id: number): { x: number; y: number } | null {
    const view = this.characters.get(id);
    if (!view || !view.model.group.visible) return null;
    const p = view.model.group.position;
    return this.toScreen(p.x, p.y + bubbleHeight(view.stance) * view.model.group.scale.y, p.z);
  }

  /** The point of the page above an object, or null if it is not on the level on screen. */
  objectAnchor(object: WorldObject): { x: number; y: number } | null {
    if (object.level !== this.level) return null;
    return this.toScreen(object.x + object.w / 2, object.level * LEVEL_HEIGHT + 1.25, object.y + object.h / 2);
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  /**
   * Draws one frame. `fraction` is how far the simulation is into its next
   * tick, so movement looks smooth at any speed.
   */
  render(sim: Sim, fraction: number, dtSeconds: number): void {
    this.seconds += dtSeconds;
    this.updateCamera(dtSeconds);
    this.house.update(dtSeconds);

    let routeOwner: Character | null = null;
    this.selectRing.visible = false;
    const ease = Math.min(1, dtSeconds * 9);
    for (const c of sim.characters) {
      let view = this.characters.get(c.id);
      if (!view) {
        view = {
          model: buildCharacter(c.look),
          marker: buildMarker(0x9fd0ff),
          stance: { stride: 0, moving: 0, sit: 0, lie: 0, use: 0, dance: 0, jump: 0 },
          on: 0,
          spot: { x: c.x, lift: 0, z: c.y, turn: 0 },
        };
        this.scene.add(view.model.group, view.marker);
        this.characters.set(c.id, view);
      }
      const x = c.prevX + (c.x - c.prevX) * fraction;
      const y = c.prevY + (c.y - c.prevY) * fraction;
      const floor = (c.prevHeight + (c.height - c.prevHeight) * fraction) * LEVEL_HEIGHT;
      const walking = c.activity === 'walking' || c.activity === 'on-stairs';

      // What the body is doing, eased so that poses flow into each other.
      const pose = c.pose;
      const on = pose.on === null ? null : sim.world.objects[pose.on]!;
      const doing = c.task !== null && c.task.phase === 'doing';
      const st = view.stance;
      st.stride = c.distanceWalked;
      st.moving += ((walking ? 1 : 0) - st.moving) * ease;
      st.sit += ((pose.kind === 'sit' ? 1 : 0) - st.sit) * ease;
      st.lie += ((pose.kind === 'lie' ? 1 : 0) - st.lie) * ease;
      st.use += ((pose.kind === 'use' ? 1 : 0) - st.use) * ease;
      st.dance += ((doing && c.task!.action === 'dance' ? 1 : 0) - st.dance) * ease;
      st.jump += ((doing && on?.type.id === 'trampoline' ? 1 : 0) - st.jump) * ease;

      // On furniture the body moves from the tile it stood on to its place on the object.
      if (on) view.spot = restingSpot(c, on);
      else if (pose.kind === 'lie') view.spot = { x, lift: 0, z: y, turn: 0 };
      view.on += ((on ? 1 : 0) - view.on) * ease;
      if (view.on < 0.002) view.on = 0;
      const px = x + (view.spot.x - x) * view.on;
      const pz = y + (view.spot.z - y) * view.on;
      const py = floor + view.spot.lift * view.on;

      const here = c.level === this.level;
      view.model.group.visible = here;
      view.marker.visible = !here;
      view.model.group.position.set(px, py, pz);
      // The extra turn (lying along a sofa) only holds while on the furniture.
      const turn = on ? view.spot.turn : 0;
      view.model.group.rotation.y = turnTowards(view.model.group.rotation.y, c.heading + turn, dtSeconds * 12);
      view.marker.position.set(x, this.level * LEVEL_HEIGHT, y);
      poseCharacter(view.model, st, this.seconds);

      if (c.id === this.selected) {
        this.selectRing.visible = true;
        this.selectRing.position.set(px, (here ? floor : this.level * LEVEL_HEIGHT) + 0.05, pz);
        if (c.route.length > 0) routeOwner = c;
      } else if (this.selected === null && c.route.length > 0 && !routeOwner) {
        routeOwner = c;
      }
    }

    this.drawRoute(routeOwner, fraction);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(dt: number): void {
    const wanted = Math.PI / 4 + (this.corner * Math.PI) / 2;
    this.azimuth = turnTowards(this.azimuth, wanted, dt * 5);
    this.target.y += (this.targetY - this.target.y) * Math.min(1, dt * 10);

    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    const half = this.zoom / 2;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.position.set(
      this.target.x + Math.cos(ELEVATION) * Math.sin(this.azimuth) * CAMERA_DISTANCE,
      this.target.y + Math.sin(ELEVATION) * CAMERA_DISTANCE,
      this.target.z + Math.cos(ELEVATION) * Math.cos(this.azimuth) * CAMERA_DISTANCE,
    );
    this.camera.lookAt(this.target);
    this.camera.updateProjectionMatrix();
  }

  private drawRoute(c: Character | null, fraction: number): void {
    if (!c || !this.showPaths) {
      this.pathLine.visible = false;
      this.goalRing.visible = false;
      return;
    }
    // From the character, through every tile still to walk to. Stairs change height.
    const count = c.route.length + 1;
    if (this.pathPoints.length < count * 3) {
      this.pathPoints = new Float32Array(Math.max(count * 3, this.pathPoints.length * 2, 192));
      this.pathGeometry.dispose();
      this.pathGeometry.setAttribute('position', new THREE.BufferAttribute(this.pathPoints, 3));
    }
    const points = this.pathPoints;
    const lift = 0.08;
    points[0] = c.prevX + (c.x - c.prevX) * fraction;
    points[1] = (c.prevHeight + (c.height - c.prevHeight) * fraction) * LEVEL_HEIGHT + lift;
    points[2] = c.prevY + (c.y - c.prevY) * fraction;
    c.route.forEach((step, i) => {
      points[i * 3 + 3] = step.x + 0.5;
      points[i * 3 + 4] = step.level * LEVEL_HEIGHT + lift;
      points[i * 3 + 5] = step.y + 0.5;
    });
    this.pathGeometry.getAttribute('position').needsUpdate = true;
    this.pathGeometry.setDrawRange(0, count);
    this.pathLine.visible = true;

    const goal = c.goal;
    this.goalRing.visible = goal !== null && goal.level === this.level;
    if (goal) this.goalRing.position.set(goal.x + 0.5, goal.level * LEVEL_HEIGHT + 0.04, goal.y + 0.5);
  }
}

/** Moves an angle towards another by the shortest way round. */
function turnTowards(current: number, wanted: number, amount: number): number {
  let diff = (wanted - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) < 1e-4) return wanted;
  return current + diff * Math.min(1, amount);
}

/** Where a character rests on a piece of furniture: the nearest seat, or along the bed. */
function restingSpot(c: Character, object: WorldObject): { x: number; lift: number; z: number; turn: number } {
  const seat = SEATS[object.type.id];
  const lift = seat?.lift ?? 0.45;
  const cx = object.x + object.w / 2;
  const cz = object.y + object.h / 2;
  // The nearest place on the object to where they stood.
  let dx = Math.min(object.x + object.w - 0.5, Math.max(object.x + 0.5, c.x)) - cx;
  let dz = Math.min(object.y + object.h - 0.5, Math.max(object.y + 0.5, c.y)) - cz;
  const facing = FACING_ANGLE[object.facing];
  let turn = 0;
  if (c.pose.kind === 'lie') {
    // Lie along the long side, in the middle of it.
    if (object.type.w > object.type.h) turn = seat?.lieTurn ?? Math.PI / 2;
    const ax = Math.sin(facing + turn);
    const az = Math.cos(facing + turn);
    const along = dx * ax + dz * az;
    dx -= along * ax;
    dz -= along * az;
  }
  const forward = seat?.forward ?? 0;
  return { x: cx + dx + Math.sin(facing) * forward, lift, z: cz + dz + Math.cos(facing) * forward, turn };
}
