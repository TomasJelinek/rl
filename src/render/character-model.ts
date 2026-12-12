import * as THREE from 'three';
import type { Look } from '../sim/agent/character.ts';
import { ball, box, mat } from './build.ts';

export interface CharacterModel {
  group: THREE.Group;
  /** Everything above the floor; bobs while walking, tips over to lie down. */
  body: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  /** An unseen shape round the figure that makes it easy to click. */
  pickShape: THREE.Mesh;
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
}

/** Height of the hips above the feet. */
const HIP = 0.56;
/** How far the body drops when sitting, so the hips rest on the seat. */
const SIT_DROP = 0.5;

const PICK_GEOMETRY = new THREE.CylinderGeometry(0.34, 0.34, 1.6, 8);

/**
 * A chunky figure: capsule body, sphere head, box limbs (docs/design.md section 17).
 * It faces +z and stands on y = 0. Limbs hang from pivots so they can swing.
 */
export function buildCharacter(look: Look): CharacterModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.34, 3, 8), mat(look.shirt));
  torso.position.y = 0.85;
  torso.scale.z = 0.8;
  torso.castShadow = true;
  body.add(torso);

  ball(body, look.skin, 0.19, 0, 1.3, 0);
  // Hair: a cap on the back and top of the head.
  const hair = ball(body, look.hair, 0.2, 0, 1.37, -0.05);
  hair.scale.set(0.2, 0.16, 0.19);
  box(body, 0x2b2b30, 0.04, 0.04, 0.02, -0.07, 1.3, 0.19);
  box(body, 0x2b2b30, 0.04, 0.04, 0.02, 0.07, 1.3, 0.19);

  const limb = (color: number, x: number, y: number, w: number, len: number, hand?: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    box(pivot, color, w, len, w, 0, -len, 0);
    if (hand !== undefined) box(pivot, hand, w, 0.08, w, 0, -len - 0.08, 0);
    body.add(pivot);
    return pivot;
  };

  const legL = limb(look.trousers, -0.1, HIP, 0.13, 0.5);
  const legR = limb(look.trousers, 0.1, HIP, 0.13, 0.5);
  box(legL, 0x2b2b30, 0.14, 0.06, 0.2, 0, -0.56, 0.03);
  box(legR, 0x2b2b30, 0.14, 0.06, 0.2, 0, -0.56, 0.03);
  const armL = limb(look.shirt, -0.27, 1.04, 0.1, 0.36, look.skin);
  const armR = limb(look.shirt, 0.27, 1.04, 0.1, 0.36, look.skin);

  const pickShape = new THREE.Mesh(PICK_GEOMETRY);
  pickShape.position.y = 0.8;
  pickShape.visible = false;
  body.add(pickShape);

  group.scale.setScalar(look.height);
  return { group, body, legL, legR, armL, armR, pickShape };
}

/** Procedural animation: walking, sitting, lying, busy hands, dancing, jumping. */
export function poseCharacter(model: CharacterModel, s: Stance, seconds: number): void {
  const upright = 1 - Math.max(s.sit, s.lie);
  const phase = s.stride * Math.PI * 2.2;
  const swing = Math.sin(phase) * 0.7 * s.moving * upright;
  const beat = Math.sin(seconds * 6.5);
  const hop = Math.abs(Math.sin(seconds * 4.2));

  // Legs: stride when walking, out in front when sitting, tucked when in the air.
  const tuck = s.jump * hop * 0.5;
  model.legL.rotation.x = swing - 1.45 * s.sit - tuck + beat * 0.25 * s.dance;
  model.legR.rotation.x = -swing - 1.45 * s.sit - tuck - beat * 0.25 * s.dance;

  // Arms: swing, reach forward when busy, wave when dancing, up when jumping.
  const busy = s.use * (-1.05 + Math.sin(seconds * 7) * 0.16);
  const rest = -0.35 * s.sit * (1 - s.use);
  const up = -2.4 * s.jump * hop;
  model.armL.rotation.x = -swing * 0.8 + busy + rest + up + beat * 1.3 * s.dance;
  model.armR.rotation.x = swing * 0.8 + busy * 0.9 + rest + up - beat * 1.3 * s.dance;

  const breathe = Math.sin(seconds * 2) * 0.006 * (1 - s.moving);
  const bob = Math.abs(Math.sin(phase)) * 0.05 * s.moving * upright;
  const air = s.jump * hop * 0.55 + s.dance * Math.abs(beat) * 0.07;
  // Lying: tip onto the back, and slide so the middle of the body is where the feet were.
  model.body.rotation.x = (-Math.PI / 2) * s.lie;
  model.body.rotation.z = Math.sin(phase) * 0.04 * s.moving * upright + beat * 0.12 * s.dance;
  model.body.position.set(0, bob + breathe + air - SIT_DROP * s.sit * (1 - s.lie) + 0.17 * s.lie, 0.75 * s.lie);
}

/** How high above the figure's origin a thought bubble should float. */
export function bubbleHeight(s: Stance): number {
  return 1.78 - SIT_DROP * s.sit * (1 - s.lie) - 1.1 * s.lie + s.jump * 0.3;
}

/** The faded marker shown for a character on another level. */
export function buildMarker(color: number): THREE.Group {
  const g = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthTest: false });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), material);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.03;
  const pin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 8), material);
  pin.rotation.x = Math.PI;
  pin.position.y = 0.9;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), material);
  head.position.y = 1.2;
  g.add(disc, pin, head);
  g.renderOrder = 10;
  return g;
}
