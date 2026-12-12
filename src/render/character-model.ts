import * as THREE from 'three';
import type { Gait, Look } from '../sim/agent/character.ts';
import { ball, box, cone, cyl, mat, rod } from './build.ts';

export interface CharacterModel {
  group: THREE.Group;
  /** Everything above the floor; bobs while walking, tips over to lie down. */
  body: THREE.Group;
  /** Head and hair; nods forward for a slouch, a sulk or tears. */
  head: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  /** Tom's towel, hanging from the shoulders. */
  cape: THREE.Group | null;
  /** An unseen shape round the figure that makes it easy to click. */
  pickShape: THREE.Mesh;
  /** How this person walks (docs/design.md section 4.11). */
  gait: GaitStyle;
  /** Every mesh that is drawn, and the material each was built with. */
  meshes: THREE.Mesh[];
  solid: THREE.Material[];
}

/** How a figure is held, each part from 0 (not at all) to 1 (fully). */
export interface Stance {
  /** Distance walked in tiles; drives the stride. */
  stride: number;
  moving: number;
  sit: number;
  lie: number;
  /** Hands busy in front: cooking, washing, typing. */
  use: number;
  dance: number;
  /** Bouncing on the trampoline. */
  jump: number;
  /** Arms out to hold someone. */
  hug: number;
  /** Head hanging: worn out, sulking, in tears. */
  droop: number;
  /** Hands to the face, shoulders shaking. */
  sob: number;
  /** In a rage: fists clenched, feet stamping. */
  stamp: number;
  /** Running wild: arms flailing overhead. */
  wild: number;
  /** Too much energy to stand still. */
  fidget: number;
}

export function restingStance(): Stance {
  return { stride: 0, moving: 0, sit: 0, lie: 0, use: 0, dance: 0, jump: 0, hug: 0, droop: 0, sob: 0, stamp: 0, wild: 0, fidget: 0 };
}

/** The numbers behind a walk: how often the feet fall, how far everything swings. */
interface GaitStyle {
  /** Leg cycles per tile, times two: more is shorter, quicker steps. */
  pace: number;
  /** How far the legs swing. */
  swing: number;
  /** How far the arms swing with them. */
  arms: number;
  /** How high the body rises with each step. */
  bob: number;
  /** How far the body rolls from side to side. */
  sway: number;
  /** How far the body leans forward. */
  lean: number;
  /** How far the head hangs. */
  nod: number;
}

const PLAIN_GAIT: GaitStyle = { pace: 2.2, swing: 0.7, arms: 0.56, bob: 0.05, sway: 0.04, lean: 0, nod: 0 };
const GAITS: Record<Gait, GaitStyle> = {
  // Slow, big steps and a roll of the shoulders.
  heavy: { pace: 1.5, swing: 0.85, arms: 0.4, bob: 0.03, sway: 0.09, lean: 0.03, nod: 0 },
  // Quick short steps, elbows working.
  brisk: { pace: 3, swing: 0.48, arms: 0.75, bob: 0.025, sway: 0.015, lean: 0.07, nod: 0 },
  // Head down, hands hardly moving.
  slouch: { pace: 1.9, swing: 0.55, arms: 0.12, bob: 0.015, sway: 0.03, lean: 0.15, nod: 0.3 },
  // A hop in every step.
  bouncy: { pace: 2.3, swing: 0.8, arms: 0.85, bob: 0.19, sway: 0.07, lean: 0, nod: -0.06 },
};

/** Height of the hips above the feet. */
const HIP = 0.56;
/** Height of the neck, where the head turns. */
const NECK = 1.14;
/** How far the body drops when sitting, so the hips rest on the seat. */
const SIT_DROP = 0.5;
const DARK = 0x2b2b30;

const PICK_GEOMETRY = new THREE.CylinderGeometry(0.34, 0.34, 1.6, 8);
/** Half a ring: the band of a pair of headphones. */
const BAND_GEOMETRY = new THREE.TorusGeometry(0.155, 0.022, 5, 10, Math.PI);

/** Ghosts are drawn after everything else, so nothing on the floor on screen covers them. */
const GHOST_ORDER = 20;

/** A darker or lighter shade of a colour. */
function shade(color: number, factor: number): number {
  const part = (shift: number): number => Math.min(255, Math.round(((color >> shift) & 255) * factor));
  return (part(16) << 16) | (part(8) << 8) | part(0);
}

/**
 * A chunky figure: capsule body, sphere head, box limbs (docs/design.md section 17).
 * It faces +z and stands on y = 0. Limbs hang from pivots so they can swing.
 * Build, hair and one signature item make each person a shape of their own
 * (section 4.11).
 */
export function buildCharacter(look: Look): CharacterModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const build = look.build ?? 1;
  const thick = 0.75 + 0.25 * build;

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.34, 3, 8), mat(look.shirt));
  torso.position.y = 0.85;
  torso.scale.set(build, 1, 0.8 * thick);
  torso.castShadow = true;
  body.add(torso);

  // --- Head: children have big heads for their size.
  const head = new THREE.Group();
  head.position.y = NECK;
  head.scale.setScalar(1 + (1 - look.height) * 0.45);
  body.add(head);
  ball(head, look.skin, 0.19, 0, 0.16, 0);
  box(head, DARK, 0.04, 0.04, 0.02, -0.07, 0.16, 0.19);
  box(head, DARK, 0.04, 0.04, 0.02, 0.07, 0.16, 0.19);
  buildHair(head, look);

  const limb = (color: number, x: number, y: number, w: number, len: number, hand?: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    box(pivot, color, w, len, w, 0, -len, 0);
    if (hand !== undefined) box(pivot, hand, w, 0.08, w, 0, -len - 0.08, 0);
    body.add(pivot);
    return pivot;
  };

  const legX = 0.1 * (0.7 + 0.3 * build);
  const legL = limb(look.trousers, -legX, HIP, 0.13 * thick, 0.5);
  const legR = limb(look.trousers, legX, HIP, 0.13 * thick, 0.5);
  const runner = look.item === 'running-shoes';
  for (const leg of [legL, legR]) {
    if (runner) {
      // Bright, a size too big, with a white sole: seen from across the garden.
      box(leg, 0xf4f1e6, 0.17, 0.03, 0.27, 0, -0.56, 0.04);
      box(leg, 0x2fd6c0, 0.16, 0.07, 0.25, 0, -0.53, 0.04);
      box(leg, 0xf4f1e6, 0.165, 0.02, 0.08, 0, -0.5, 0.06);
    } else box(leg, DARK, 0.14, 0.06, 0.2, 0, -0.56, 0.03);
  }
  const armX = 0.2 * build + 0.07;
  const armL = limb(look.shirt, -armX, 1.04, 0.1 * thick, 0.36, look.skin);
  const armR = limb(look.shirt, armX, 1.04, 0.1 * thick, 0.36, look.skin);

  let cape: THREE.Group | null = null;
  if (look.item === 'overalls') buildOveralls(body, legL, look, build, thick);
  else if (look.item === 'headphones') buildHeadphones(body, build);
  else if (look.item === 'cape') cape = buildCape(body, build);

  const pickShape = new THREE.Mesh(PICK_GEOMETRY);
  pickShape.position.y = 0.8;
  pickShape.visible = false;
  body.add(pickShape);

  const meshes: THREE.Mesh[] = [];
  group.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && mesh !== pickShape) meshes.push(mesh);
  });

  group.scale.setScalar(look.height);
  return {
    group,
    body,
    head,
    legL,
    legR,
    armL,
    armR,
    cape,
    pickShape,
    gait: look.gait ? GAITS[look.gait] : PLAIN_GAIT,
    meshes,
    solid: meshes.map((mesh) => mesh.material as THREE.Material),
  };
}

/** Hair, in the head's own space: the head is a ball of radius 0.19 centred at y = 0.16. */
function buildHair(head: THREE.Group, look: Look): void {
  const color = look.hair;
  const style = look.hairStyle ?? 'short';
  // Every style starts from a cap on the back and top of the head.
  const cap = ball(head, color, 0.2, 0, 0.23, -0.05);
  cap.scale.set(0.2, 0.16, 0.19);
  if (style === 'bob') {
    // Chin length, straight round the sides and back.
    cap.scale.set(0.215, 0.17, 0.205);
    box(head, color, 0.05, 0.22, 0.27, -0.19, 0.02, -0.03);
    box(head, color, 0.05, 0.22, 0.27, 0.19, 0.02, -0.03);
    box(head, color, 0.4, 0.26, 0.06, 0, 0.0, -0.18);
  } else if (style === 'long') {
    // Down the back to the shoulder blades, with a strand each side of the face.
    box(head, color, 0.36, 0.52, 0.08, 0, -0.26, -0.17);
    box(head, color, 0.05, 0.32, 0.16, -0.19, -0.08, -0.04);
    box(head, color, 0.05, 0.32, 0.16, 0.19, -0.08, -0.04);
  } else if (style === 'spiky') {
    const spikes: [number, number, number, number][] = [
      [0, 0.33, 0.02, 0],
      [-0.1, 0.3, -0.02, 0.5],
      [0.1, 0.3, -0.02, -0.5],
      [0, 0.31, -0.11, 0],
      [-0.06, 0.32, 0.09, 0.25],
      [0.06, 0.32, 0.09, -0.25],
    ];
    for (const [x, y, z, tilt] of spikes) {
      const spike = cone(head, color, 0.06, 0.15, x, y, z, 5);
      spike.rotation.z = tilt;
    }
  }
}

/** Viktor's overalls: a bib with straps over the shoulders, brass buttons and an oil stain. */
function buildOveralls(body: THREE.Group, leg: THREE.Group, look: Look, build: number, thick: number): void {
  const cloth = shade(look.trousers, 0.72);
  const front = 0.16 * thick;
  // The trousers come up over the waist.
  const waist = cyl(body, cloth, 0.207, 0.2, 0, 0.56, 0, 10);
  waist.scale.set(0.207 * build, 0.2, 0.207 * 0.8 * thick);
  box(body, cloth, 0.26 * build, 0.27, 0.05, 0, 0.74, front - 0.005);
  box(body, shade(cloth, 0.8), 0.13 * build, 0.09, 0.02, 0, 0.82, front + 0.02);
  for (const side of [-1, 1]) {
    const x = side * 0.1 * build;
    box(body, cloth, 0.055, 0.2, 0.04, x, 1.0, front - 0.03);
    box(body, cloth, 0.055, 0.035, 0.3 * thick, x, 1.175, -0.01);
    box(body, cloth, 0.055, 0.42, 0.04, x, 0.76, -front + 0.01);
    box(body, 0xcaa24a, 0.04, 0.04, 0.02, x, 0.95, front + 0.02);
  }
  // Oil on one knee.
  box(leg, 0x25221f, 0.09, 0.1, 0.02, 0.01, -0.3, 0.065 * thick);
}

/** Ema's headphones, round her neck: a band behind, and the two cups resting on her chest. */
function buildHeadphones(body: THREE.Group, build: number): void {
  const band = new THREE.Mesh(BAND_GEOMETRY, mat(DARK));
  band.position.set(0, NECK - 0.01, 0.03);
  // The half ring lies flat and opens to the front.
  band.rotation.x = -Math.PI / 2;
  band.scale.x = build;
  band.castShadow = true;
  body.add(band);
  for (const side of [-1, 1]) {
    const x = side * 0.125 * build;
    // From the ends of the band down to the cups.
    box(body, DARK, 0.035, 0.1, 0.035, side * 0.155 * build, NECK - 0.1, 0.07);
    rod(body, 0xece6d8, 0.085, 0.06, x, NECK - 0.1, 0.135, 'z');
    rod(body, 0xb7e04a, 0.045, 0.07, x, NECK - 0.1, 0.14, 'z');
  }
}

/** Tom's cape: a bath towel tied round the neck. It hangs from a pivot, so it can fly out behind. */
function buildCape(body: THREE.Group, build: number): THREE.Group {
  const red = 0xc8443c;
  const collar = cyl(body, red, 0.19, 0.06, 0, NECK - 0.05, 0, 8);
  collar.scale.set(0.19 * build + 0.03, 0.06, 0.17);
  box(body, red, 0.08, 0.07, 0.06, 0, NECK - 0.08, 0.17);
  const pivot = new THREE.Group();
  pivot.position.set(0, NECK - 0.02, -0.16);
  box(pivot, red, 0.44, 0.6, 0.03, 0, -0.6, 0);
  // The stripe at the hem that says it is a towel.
  box(pivot, 0xf4f1e6, 0.445, 0.06, 0.035, 0, -0.54, 0);
  body.add(pivot);
  return pivot;
}

/**
 * Procedural animation: walking (each in their own way), sitting, lying, busy
 * hands, dancing, jumping, and what a meltdown looks like from across the room.
 */
export function poseCharacter(model: CharacterModel, s: Stance, seconds: number): void {
  const gait = model.gait;
  const upright = 1 - Math.max(s.sit, s.lie);
  const still = 1 - s.moving;
  const phase = s.stride * Math.PI * gait.pace;
  const step = Math.sin(phase);
  const walking = s.moving * upright;
  const swing = step * gait.swing * walking;
  const beat = Math.sin(seconds * 6.5);
  const hop = Math.abs(Math.sin(seconds * 4.2));
  // A rage: one foot after the other comes down hard, and the whole figure shakes.
  const stamp = Math.sin(seconds * 9) * s.stamp * still * upright;
  const shake = Math.sin(seconds * 23) * s.stamp;
  const flail = Math.sin(seconds * 11) * 0.55;

  // Legs: stride when walking, out in front when sitting, tucked when in the air.
  const tuck = s.jump * hop * 0.5;
  model.legL.rotation.x = swing - 1.45 * s.sit - tuck + beat * 0.25 * s.dance - Math.max(0, stamp) * 0.95;
  model.legR.rotation.x = -swing - 1.45 * s.sit - tuck - beat * 0.25 * s.dance - Math.max(0, -stamp) * 0.95;

  // Arms: swing, reach forward when busy, wave when dancing, up when jumping.
  // Tears, a hug, a rage and running wild each take the arms over.
  const taken = Math.min(1, s.hug + s.sob + s.wild);
  const armSwing = step * gait.arms * walking * (1 - taken);
  const busy = s.use * (1 - taken) * (-1.05 + Math.sin(seconds * 7) * 0.16);
  const rest = -0.35 * s.sit * (1 - s.use) * (1 - taken);
  const up = -2.4 * s.jump * hop;
  const held = -1.35 * s.hug - 2.5 * s.sob + s.stamp * (1 - taken) * (-0.5 + shake * 0.1);
  model.armL.rotation.x = -armSwing + busy + rest + up + held + s.wild * (-2.6 + flail) + beat * 1.3 * s.dance;
  model.armR.rotation.x = armSwing + busy * 0.9 + rest + up + held + s.wild * (-2.6 - flail) - beat * 1.3 * s.dance;
  // Hands come together in front for a hug, and up to the face for tears.
  const inward = 0.3 * s.hug + 0.42 * s.sob - 0.25 * s.wild;
  model.armL.rotation.z = inward;
  model.armR.rotation.z = -inward;

  model.head.rotation.x = gait.nod + 0.55 * s.droop + 0.2 * s.sob;
  model.head.rotation.z = shake * 0.06;

  const breathe = Math.sin(seconds * 2) * 0.006 * still;
  const bob = Math.abs(step) * gait.bob * walking;
  const air = s.jump * hop * 0.55 + s.dance * Math.abs(beat) * 0.07;
  const jitter = (Math.abs(Math.sin(seconds * 8)) * 0.04 * s.fidget + Math.abs(Math.sin(seconds * 5)) * 0.012 * s.sob) * still * upright;
  // A slouch leans even when standing; the others only into their stride.
  const lean = (gait.lean * (gait.nod > 0.2 ? 0.6 + 0.4 * s.moving : s.moving) + 0.08 * s.droop) * upright;
  // Lying: tip onto the back, and slide so the middle of the body is where the feet were.
  model.body.rotation.x = (-Math.PI / 2) * s.lie + lean;
  model.body.rotation.z = step * gait.sway * walking + beat * 0.12 * s.dance + shake * 0.025;
  model.body.position.set(0, bob + breathe + air + jitter - SIT_DROP * s.sit * (1 - s.lie) + 0.17 * s.lie, 0.75 * s.lie);

  // The cape hangs, flies out behind at a run, and flaps with every hop.
  if (model.cape) model.cape.rotation.x = (0.1 + walking * (0.55 + Math.abs(step) * 0.3) + s.jump * hop * 0.9 + s.wild * 0.3) * (1 - s.lie);
}

/** How high above the figure's origin a thought bubble should float. */
export function bubbleHeight(s: Stance): number {
  return 1.78 - SIT_DROP * s.sit * (1 - s.lie) - 1.1 * s.lie + s.jump * 0.3;
}

/**
 * The material of a ghost: someone on a floor that is not on screen, drawn as
 * a faint flat shape in their own colour (docs/design.md section 2).
 *
 * A figure is many overlapping boxes. Drawn see-through, the overlaps would
 * show as darker patches, so each ghost marks the pixels it has painted (in
 * the stencil buffer, under a number of its own) and paints each only once.
 */
export function ghostMaterial(color: number, id: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.3,
    depthTest: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: id + 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
}

/**
 * Switches a figure between solid and ghost, and its shadow on or off.
 * Only called when one of the two changes, never every frame.
 */
export function dressCharacter(model: CharacterModel, ghost: THREE.Material | null, shadow: boolean): void {
  model.meshes.forEach((mesh, i) => {
    mesh.material = ghost ?? model.solid[i]!;
    mesh.renderOrder = ghost ? GHOST_ORDER : 0;
    mesh.castShadow = shadow && ghost === null;
  });
}
