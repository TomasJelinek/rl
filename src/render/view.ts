import * as THREE from 'three';
import { energyState, type Character } from '../sim/agent/character.ts';
import type { Sim } from '../sim/sim.ts';
import type { TilePos, WorldObject } from '../sim/world/types.ts';
import type { World } from '../sim/world/world.ts';
import {
  bubbleHeight,
  buildCharacter,
  dressCharacter,
  ghostMaterial,
  poseCharacter,
  restingStance,
  type CharacterModel,
  type Stance,
} from './character-model.ts';
import { queueLine, queueOffset, slotOffset, stepAside, type QueueLine, type Standing } from './crowd.ts';
import { FACING_ANGLE, HouseModel, LEVEL_HEIGHT } from './house.ts';
import { BACKGROUND, HOVER, PATH_LINE, SELECTED, TARGET } from './palette.ts';

/** The camera looks down at 30 degrees, which gives the classic 2:1 tile diamond. */
const ELEVATION = Math.PI / 6;
const CAMERA_DISTANCE = 80;
const MIN_ZOOM = 5;
const MAX_ZOOM = 40;
/** How long the floor on screen takes to fade for a peek at the one below, in seconds. */
const PEEK_SECONDS = 0.15;
/** How close two people come for a hug, in tiles. */
const ARMS_LENGTH = 0.55;
/**
 * The part of the screen the followed person may walk about in before the
 * camera moves: the page less these borders, in pixels. The borders are where
 * the panels are.
 */
const FOLLOW_BORDER = { left: 170, right: 360, top: 130, bottom: 120 };

export interface Pick {
  tile: TilePos | null;
  object: WorldObject | null;
  /** The id of the character under the pointer, or null. */
  character: number | null;
}

/** Where a character's bubble or marker goes on the page. */
export interface Anchor {
  x: number;
  y: number;
  /** 0: on the floor on screen. +1: on a floor above it. -1: on a floor below it. */
  side: number;
}

interface CharacterView {
  model: CharacterModel;
  stance: Stance;
  /** 0 standing where the simulation says .. 1 settled on a piece of furniture. */
  on: number;
  /** Where on the furniture: x, height above the floor, z, and a turn of the body. */
  spot: { x: number; lift: number; z: number; turn: number };
  /** The flat see-through material worn while on a floor that is not on screen. */
  ghostMaterial: THREE.Material;
  ghost: boolean;
  shadow: boolean;
  /** +1 above the floor on screen, -1 below it, 0 on it. */
  side: number;
  /** How far the figure is drawn from where the simulation has it, to keep clear of the others. */
  nudgeX: number;
  nudgeZ: number;
  /** How far a ghost is drawn above or below its own floor, to stand on the one on screen. */
  shift: number;
  /** Where the figure was drawn last. */
  x: number;
  y: number;
  z: number;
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
  /** Whether the view keeps the picked character's floor on screen, and the character in sight. */
  follow = true;
  /** Whether the player wants to see through to the floor below. */
  peek = false;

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
  /** 0 the plain view .. 1 the floor on screen fully faded. */
  private peekAmount = 0;
  /** A place the camera is on its way to, or null when it is at rest. */
  private goal: { x: number; z: number } | null = null;
  /** The camera is catching up with the picked character. */
  private chasing = false;
  /** The player moved the camera by hand: leave it there until the picked person is back in sight. */
  private handHeld = false;
  private lastSelected: number | null = null;
  /** The floor the picked character was on when last looked at. */
  private followedLevel: number | null = null;
  private readonly queueLines = new Map<number, QueueLine | null>();
  private readonly flames: THREE.Group[] = [];
  /** This frame's figures, in the order of the simulation's characters. */
  private readonly standing: (Standing & { level: number; wantX: number; wantZ: number })[] = [];

  constructor(container: HTMLElement, world: World) {
    this.container = container;
    this.world = world;
    this.level = world.map.spawn.level;

    // The stencil buffer is what keeps a ghost a flat, even shape (see ghostMaterial).
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, stencil: true });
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
    // The player has taken the camera: stop any move of its own.
    this.goal = null;
    this.chasing = false;
    this.handHeld = true;
    const step = this.zoom;
    const a = this.azimuth;
    // Screen right and screen down, laid flat on the ground.
    this.target.x += (Math.cos(a) * right + Math.sin(a) * down * 2) * step;
    this.target.z += (-Math.sin(a) * right + Math.cos(a) * down * 2) * step;
    this.target.x = Math.min(this.world.width + 4, Math.max(-4, this.target.x));
    this.target.z = Math.min(this.world.height + 4, Math.max(-4, this.target.z));
  }

  setLevel(level: number): void {
    if (!this.world.hasLevel(level) || level === this.level) return;
    this.level = level;
    // Nothing lies below the cellar.
    if (!this.canPeek) this.peek = false;
    this.house.showLevel(level);
    this.targetY = level * LEVEL_HEIGHT;
    this.hoverBox.visible = false;
    this.placeSun();
  }

  /** Whether there is a floor below the one on screen to peek at. */
  get canPeek(): boolean {
    return this.world.hasLevel(this.level - 1);
  }

  /** Moves the camera, smoothly, to look at a point of the map. */
  centreOn(x: number, y: number): void {
    this.goal = { x, z: y };
    this.chasing = false;
    this.handHeld = false;
  }

  /**
   * A picture of the view as it stands, or with the camera over a spot of
   * the floor on screen: a small JPEG as a data URL, for the photo album
   * (docs/design.md section 2). Null if there is nothing to take one of.
   */
  photo(at: { x: number; y: number } | null = null, width = 420): string | null {
    const source = this.canvas;
    if (source.width === 0 || source.height === 0) return null;
    const x = this.target.x;
    const z = this.target.z;
    if (at) {
      this.target.x = at.x;
      this.target.z = at.y;
      this.updateCamera(0);
    }
    // Drawn and read in one go: the picture is only there until the browser shows the frame.
    this.renderer.render(this.scene, this.camera);
    const copy = document.createElement('canvas');
    // Four by three, out of the middle of the view: closer in for a picture of somebody.
    const sh = Math.round(source.height * (at ? 0.6 : 0.8));
    const sw = Math.min(source.width, Math.round((sh * 4) / 3));
    copy.width = width;
    copy.height = Math.round((width * sh) / sw);
    const context = copy.getContext('2d');
    let url: string | null = null;
    if (context) {
      context.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, copy.width, copy.height);
      try {
        url = copy.toDataURL('image/jpeg', 0.82);
      } catch {
        url = null;
      }
    }
    if (at) {
      this.target.x = x;
      this.target.z = z;
      this.updateCamera(0);
      this.renderer.render(this.scene, this.camera);
    }
    return url;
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
    // Those on the floor on screen come before the ghosts of those who are not.
    let character: number | null = null;
    let nearest = Infinity;
    for (const [id, view] of this.characters) {
      if (!view.model.group.visible) continue;
      const hit = this.raycaster.intersectObject(view.model.pickShape, false)[0];
      if (!hit) continue;
      const distance = hit.distance + (view.side === 0 ? 0 : 1000);
      if (distance < nearest) {
        nearest = distance;
        character = id;
      }
    }
    if (character !== null) return { character, object: null, tile: null };

    const furniture = this.house.levels.get(this.level)!.furniture;
    const hits = this.raycaster.intersectObjects(furniture.children, true);
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node && node.userData.objectIndex === undefined) node = node.parent;
      const object = node ? this.world.objects[node.userData.objectIndex as number] : undefined;
      // A thing the Voice has put out of sight can still be clicked where it was, to put it back.
      if (node && object && (node.visible || object.hidden)) {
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

  /**
   * The point of the page just above a character's head, and whether they are
   * on the floor on screen (a bubble goes there) or not (only a small marker).
   */
  anchor(id: number): Anchor | null {
    const view = this.characters.get(id);
    // Out of the house: nothing to point at.
    if (!view || !view.model.group.visible) return null;
    const at = this.toScreen(view.x, view.y + bubbleHeight(view.stance) * view.model.group.scale.y, view.z);
    return { x: at.x, y: at.y, side: view.side };
  }

  /** The point of the page over a spot on the floor (in tiles, fractions allowed), or null if it is not on the level on screen. */
  spotAnchor(level: number, x: number, y: number, height: number): { x: number; y: number } | null {
    if (level !== this.level) return null;
    return this.toScreen(x, level * LEVEL_HEIGHT + height, y);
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
    this.followPicked(sim);
    this.updatePeek(dtSeconds);
    this.updateCamera(dtSeconds);
    this.house.update(dtSeconds);
    for (const object of sim.world.objects) if (object.type.small) this.house.setShown(object.index, !object.hidden);

    const ease = Math.min(1, dtSeconds * 9);
    const peeking = this.peekAmount > 0;
    const shownFloor = this.level * LEVEL_HEIGHT;
    const standing = this.standing;
    standing.length = 0;

    // --- First: where the simulation has everyone, and what each body is doing.
    for (const c of sim.characters) {
      let view = this.characters.get(c.id);
      if (!view) {
        view = {
          model: buildCharacter(c.look),
          stance: restingStance(),
          on: 0,
          spot: { x: c.x, lift: 0, z: c.y, turn: 0 },
          ghostMaterial: ghostMaterial(c.color, c.id),
          ghost: false,
          shadow: true,
          side: 0,
          nudgeX: 0,
          nudgeZ: 0,
          shift: c.level === this.level ? 0 : shownFloor - c.level * LEVEL_HEIGHT,
          x: c.x,
          y: c.height * LEVEL_HEIGHT,
          z: c.y,
        };
        this.scene.add(view.model.group);
        this.characters.set(c.id, view);
      }
      const x = c.prevX + (c.x - c.prevX) * fraction;
      const y = c.prevY + (c.y - c.prevY) * fraction;
      const walking = c.activity === 'walking' || c.activity === 'on-stairs';

      // What the body is doing, eased so that poses flow into each other.
      const pose = c.pose;
      const on = pose.on === null ? null : sim.world.objects[pose.on]!;
      const task = c.task;
      const doing = task !== null && task.phase === 'doing';
      const toPerson = doing && task.person !== null ? task.action : null;
      // A meltdown should read from across the room (docs/design.md section 4.7).
      const melt = pose.asleep ? null : (c.meltdown?.style ?? null);
      const energy = pose.asleep ? 'normal' : energyState(c);
      const st = view.stance;
      const to = (now: number, target: number): number => now + (target - now) * ease;
      st.stride = c.distanceWalked;
      st.moving = to(st.moving, walking ? 1 : 0);
      st.sit = to(st.sit, pose.kind === 'sit' ? 1 : 0);
      st.lie = to(st.lie, pose.kind === 'lie' ? 1 : 0);
      st.use = to(st.use, pose.kind === 'use' ? 1 : 0);
      st.dance = to(st.dance, doing && task.action === 'dance' ? 1 : 0);
      st.jump = to(st.jump, doing && on?.type.id === 'trampoline' ? 1 : 0);
      st.hug = to(st.hug, toPerson === 'hug' || toPerson === 'comfort' ? 1 : 0);
      st.stamp = to(st.stamp, melt === 'rage' ? 1 : toPerson === 'row' ? 0.6 : 0);
      st.sob = to(st.sob, melt === 'cry' && !walking ? 1 : 0);
      st.wild = to(st.wild, melt === 'chaos' ? 1 : 0);
      st.droop = to(st.droop, melt === 'cry' || melt === 'hide' ? 1 : energy === 'exhausted' ? 0.7 : energy === 'sleepy' ? 0.35 : 0);
      st.fidget = to(st.fidget, energy === 'hyper' ? 1 : 0);

      // On furniture the body moves from the tile it stood on to its place on the object.
      if (on) view.spot = restingSpot(c, on);
      else if (pose.kind === 'lie') view.spot = { x, lift: 0, z: y, turn: 0 };
      view.on += ((on ? 1 : 0) - view.on) * ease;
      if (view.on < 0.002) view.on = 0;
      standing.push({
        x: x + (view.spot.x - x) * view.on,
        y: y + (view.spot.z - y) * view.on,
        // Seated, lying or on the stairs: not one to step aside.
        fixed: on !== null || pose.kind === 'lie' || c.activity === 'on-stairs',
        level: c.level,
        wantX: 0,
        wantZ: 0,
      });
    }

    this.makeRoom(sim, dtSeconds);

    // --- Then: put every figure in its place.
    let routeOwner: Character | null = null;
    this.selectRing.visible = false;
    sim.characters.forEach((c, i) => {
      const view = this.characters.get(c.id)!;
      // At work, at school, out shopping: not in the picture.
      view.model.group.visible = c.away === null;
      if (c.away) return;
      const at = standing[i]!;
      const floor = (c.prevHeight + (c.height - c.prevHeight) * fraction) * LEVEL_HEIGHT;
      const on = c.pose.on !== null;

      // Who is drawn how: solid on the floor on screen (and, during a peek, on
      // the one below); everyone else as a ghost.
      const side = c.level === this.level ? 0 : c.level > this.level ? 1 : -1;
      const under = peeking && c.level === this.level - 1;
      const ghost = side !== 0 && !under;
      // During a peek the floor on screen is glass: no shadows fall through it.
      const shadow = !(peeking && side === 0);
      if (ghost !== view.ghost || shadow !== view.shadow) {
        view.ghost = ghost;
        view.shadow = shadow;
        dressCharacter(view.model, ghost ? view.ghostMaterial : null, shadow);
      }
      view.side = side;

      // A ghost stands on the floor on screen, straight above or below where the
      // person really is. On stairs that touch that floor it stays on the steps.
      const onStairsHere = c.activity === 'on-stairs' && Math.abs(c.height - this.level) <= 1;
      const shift = ghost && !onStairsHere ? shownFloor - c.level * LEVEL_HEIGHT : 0;
      view.shift += (shift - view.shift) * Math.min(1, dtSeconds * 8);
      if (Math.abs(shift - view.shift) < 0.005) view.shift = shift;

      const free = 1 - view.on;
      const px = at.x + view.nudgeX * free;
      const pz = at.y + view.nudgeZ * free;
      const ground = floor + view.shift;
      const py = ground + view.spot.lift * view.on;
      view.x = px;
      view.y = py;
      view.z = pz;
      view.model.group.position.set(px, py, pz);
      // The extra turn (lying along a sofa) only holds while on the furniture.
      const turn = on ? view.spot.turn : 0;
      view.model.group.rotation.y = turnTowards(view.model.group.rotation.y, c.heading + turn, dtSeconds * 12);
      poseCharacter(view.model, view.stance, this.seconds);

      if (c.id === this.selected) {
        this.selectRing.visible = true;
        this.selectRing.position.set(px, ground + 0.05, pz);
        // Only the picked person's route is drawn: four at once would be a tangle.
        if (c.route.length > 0) routeOwner = c;
      }
    });

    this.drawRoute(routeOwner, fraction);
    this.drawFlames(sim);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Stepping aside (docs/implementation.md step 3). The simulation lets people
   * share a tile; here the drawn figures are moved a little so that a queue
   * stands in a line, a hug happens at arm's length, and nobody stands inside
   * anybody else. Each figure's shift is eased, so nobody jumps.
   */
  private makeRoom(sim: Sim, dtSeconds: number): void {
    const standing = this.standing;
    sim.characters.forEach((c, i) => {
      const at = standing[i]!;
      const task = c.task;
      if (!task || at.fixed) return;
      if (task.phase === 'waiting' && !task.barging && task.object !== null) {
        // Everyone waiting for the bathroom is on the same tile: fan them out in the order they came.
        const room = sim.world.roomOf(sim.world.objects[task.object]!);
        const place = room ? room.queue.indexOf(c.id) : -1;
        const line = room && place > 0 ? this.queueLineOf(room.index, sim) : null;
        if (line) {
          const arrived = Math.max(0, Math.min(1, 1.6 - Math.hypot(at.x - line.x, at.y - line.y)));
          const offset = queueOffset(line, place);
          at.wantX += offset.x * arrived;
          at.wantZ += offset.y * arrived;
        }
      } else if (task.phase === 'doing' && task.person !== null && (task.action === 'hug' || task.action === 'comfort')) {
        // The simulation stops them a tile or so apart. A hug needs to be closer.
        const other = this.characters.get(task.person);
        if (other && sim.characters[task.person]!.level === c.level) {
          const dx = other.x - at.x;
          const dz = other.z - at.y;
          const distance = Math.hypot(dx, dz);
          if (distance > ARMS_LENGTH) {
            at.wantX += (dx * (distance - ARMS_LENGTH)) / distance;
            at.wantZ += (dz * (distance - ARMS_LENGTH)) / distance;
          }
        }
      }
    });

    // Nobody inside anybody else, floor by floor.
    for (const level of this.world.levels) {
      const group: number[] = [];
      const people: Standing[] = [];
      standing.forEach((at, i) => {
        if (at.level !== level) return;
        group.push(i);
        people.push({ x: at.x + at.wantX, y: at.y + at.wantZ, fixed: at.fixed === true });
      });
      if (group.length < 2) continue;
      stepAside(people).forEach((move, k) => {
        const at = standing[group[k]!]!;
        at.wantX += move.x;
        at.wantZ += move.y;
      });
    }

    const ease = Math.min(1, dtSeconds * 8);
    sim.characters.forEach((c, i) => {
      const view = this.characters.get(c.id)!;
      const at = standing[i]!;
      view.nudgeX += (at.wantX - view.nudgeX) * ease;
      view.nudgeZ += (at.wantZ - view.nudgeZ) * ease;
    });
  }

  private queueLineOf(roomIndex: number, sim: Sim): QueueLine | null {
    let line = this.queueLines.get(roomIndex);
    if (line === undefined) {
      line = queueLine(sim.world, sim.world.rooms[roomIndex]!);
      this.queueLines.set(roomIndex, line);
    }
    return line;
  }

  /**
   * Follow (docs/design.md section 2): keeps the picked person's floor on
   * screen, and moves the camera only when they walk out of the middle of it.
   */
  private followPicked(sim: Sim): void {
    const c = this.selected === null ? undefined : sim.characters[this.selected];
    if (this.selected !== this.lastSelected) {
      this.lastSelected = this.selected;
      this.followedLevel = c ? c.level : null;
      this.handHeld = false;
      this.chasing = false;
    }
    const view = c ? this.characters.get(c.id) : undefined;
    if (!c || !view || !this.follow || c.away) {
      this.chasing = false;
      this.followedLevel = c ? c.level : null;
      return;
    }
    // Only when they change floor: the player may still look at another floor meanwhile.
    if (c.level !== this.followedLevel) {
      this.followedLevel = c.level;
      this.setLevel(c.level);
    }
    if (c.level !== this.level) {
      this.chasing = false;
      return;
    }

    if (this.inSight(view.x, view.y, view.z)) this.handHeld = false;
    else if (!this.handHeld) this.chasing = true;
    if (this.chasing) {
      this.goal = { x: view.x, z: view.z };
      // Close enough: let the camera glide to a stop here, and leave it be.
      if (Math.hypot(view.x - this.target.x, view.z - this.target.z) < 1.2) this.chasing = false;
    }
  }

  /** Whether a point of the world is on screen and clear of the panels round the edge. */
  private inSight(x: number, height: number, z: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const p = this.toScreen(x, height + 0.8, z);
    const left = Math.min(FOLLOW_BORDER.left, rect.width * 0.15);
    const right = Math.min(FOLLOW_BORDER.right, rect.width * 0.3);
    const top = Math.min(FOLLOW_BORDER.top, rect.height * 0.2);
    const bottom = Math.min(FOLLOW_BORDER.bottom, rect.height * 0.2);
    return p.x > rect.left + left && p.x < rect.right - right && p.y > rect.top + top && p.y < rect.bottom - bottom;
  }

  /** Fades the floor on screen out or back in, over a moment. */
  private updatePeek(dt: number): void {
    const wanted = this.peek && this.canPeek ? 1 : 0;
    if (this.peekAmount === wanted) return;
    const step = dt / PEEK_SECONDS;
    this.peekAmount = wanted > this.peekAmount ? Math.min(1, this.peekAmount + step) : Math.max(0, this.peekAmount - step);
    this.house.peek(this.peekAmount);
  }

  private updateCamera(dt: number): void {
    const wanted = Math.PI / 4 + (this.corner * Math.PI) / 2;
    this.azimuth = turnTowards(this.azimuth, wanted, dt * 5);
    this.target.y += (this.targetY - this.target.y) * Math.min(1, dt * 10);
    if (this.goal) {
      const amount = Math.min(1, dt * 3.5);
      this.target.x += (this.goal.x - this.target.x) * amount;
      this.target.z += (this.goal.z - this.target.z) * amount;
      if (!this.chasing && Math.hypot(this.goal.x - this.target.x, this.goal.z - this.target.z) < 0.02) this.goal = null;
    }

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
    // So that bubbles are placed by this frame's camera, not the last one's.
    this.camera.updateMatrixWorld();
  }

  /** Flames over whatever is on fire (docs/design.md section 13.5): two flickering cones and their glow. */
  private drawFlames(sim: Sim): void {
    const fires = sim.family.fires;
    for (let i = 0; i < Math.max(fires.length, this.flames.length); i++) {
      let flame = this.flames[i];
      const fire = fires[i];
      if (!fire) {
        if (flame) flame.visible = false;
        continue;
      }
      if (!flame) {
        flame = new THREE.Group();
        const outer = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 7), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85 }));
        const inner = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.75, 7), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
        outer.position.y = 0.55;
        inner.position.y = 0.4;
        flame.add(outer, inner, new THREE.PointLight(0xff8a30, 6, 5));
        this.scene.add(flame);
        this.flames[i] = flame;
      }
      const object = sim.world.objects[fire.object]!;
      // Seen on the floor it is on, and through the glass of a peek.
      flame.visible = object.level === this.level || (this.peekAmount > 0 && object.level === this.level - 1);
      const flicker = 1 + 0.18 * Math.sin(this.seconds * 17 + i * 2.1) + 0.1 * Math.sin(this.seconds * 31 + i);
      // It grows as it burns: a few minutes to full height.
      const grown = Math.min(1, 0.45 + (sim.tick - fire.since) / (8 * 20));
      flame.position.set(object.x + object.w / 2, object.level * LEVEL_HEIGHT + 0.7, object.y + object.h / 2);
      flame.scale.set(grown * (2 - flicker), grown * flicker, grown * (2 - flicker));
    }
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

/**
 * Where a character rests on a piece of furniture: their own place on a shared
 * one (a side of the double bed, a seat on the sofa), else the nearest seat.
 */
function restingSpot(c: Character, object: WorldObject): { x: number; lift: number; z: number; turn: number } {
  const seat = SEATS[object.type.id];
  const lift = seat?.lift ?? 0.45;
  const cx = object.x + object.w / 2;
  const cz = object.y + object.h / 2;
  const facing = FACING_ANGLE[object.facing];
  const forward = seat?.forward ?? 0;
  const lying = c.pose.kind === 'lie';
  // Lying along the long side (a nap on the sofa) takes the whole of it.
  const turn = lying && object.type.w > object.type.h ? (seat?.lieTurn ?? Math.PI / 2) : 0;
  const capacity = object.type.capacity ?? 1;
  let dx: number;
  let dz: number;
  if (capacity > 1 && c.task && turn === 0) {
    // Side by side across the width, each in the place the simulation gave them.
    const across = slotOffset(c.task.slot, capacity, object.type.w);
    dx = Math.cos(facing) * across;
    dz = -Math.sin(facing) * across;
  } else {
    // The nearest place on the object to where they stood.
    dx = Math.min(object.x + object.w - 0.5, Math.max(object.x + 0.5, c.x)) - cx;
    dz = Math.min(object.y + object.h - 0.5, Math.max(object.y + 0.5, c.y)) - cz;
    if (lying) {
      // Lie in the middle of the long side.
      const ax = Math.sin(facing + turn);
      const az = Math.cos(facing + turn);
      const along = dx * ax + dz * az;
      dx -= along * ax;
      dz -= along * az;
    }
  }
  return { x: cx + dx + Math.sin(facing) * forward, lift, z: cz + dz + Math.cos(facing) * forward, turn };
}
