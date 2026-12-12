import * as THREE from 'three';
import { grainTexture } from './textures.ts';

/**
 * Small helpers for building low-poly models from boxes, cylinders and
 * spheres in flat colours. Geometry and materials are shared.
 */
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_SPHERE = new THREE.SphereGeometry(1, 10, 8);
const cylinders = new Map<number, THREE.CylinderGeometry>();
const cones = new Map<number, THREE.ConeGeometry>();
const materials = new Map<string, THREE.MeshLambertMaterial>();
/** Colours that are wood, and get a grain. */
const WOODS = new Set([0x9a6b3f, 0x6e4a2a, 0xc79a63, 0x8f6238, 0x7a4f2e, 0x5a3a22, 0x8a6a4a, 0x6a4f36]);

export function mat(color: number, opacity = 1): THREE.MeshLambertMaterial {
  const key = `${color}:${opacity}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, flatShading: true });
    if (WOODS.has(color)) m.map = grainTexture();
    if (opacity < 1) {
      m.transparent = true;
      m.opacity = opacity;
      m.depthWrite = false;
    }
    materials.set(key, m);
  }
  return m;
}

/** A box of size w x h x d whose bottom centre is at (x, y, z). */
export function box(
  parent: THREE.Object3D,
  color: number,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  opacity = 1,
): THREE.Mesh {
  const mesh = new THREE.Mesh(UNIT_BOX, mat(color, opacity));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = opacityOf(mesh) >= 1;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** An upright cylinder of radius r and height h whose bottom centre is at (x, y, z). */
export function cyl(
  parent: THREE.Object3D,
  color: number,
  r: number,
  h: number,
  x = 0,
  y = 0,
  z = 0,
  sides = 10,
): THREE.Mesh {
  let geometry = cylinders.get(sides);
  if (!geometry) {
    geometry = new THREE.CylinderGeometry(1, 1, 1, sides);
    cylinders.set(sides, geometry);
  }
  const mesh = new THREE.Mesh(geometry, mat(color));
  mesh.scale.set(r, h, r);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = opacityOf(mesh) >= 1;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** A cylinder lying along the x axis (or the z axis), centred at (x, y, z). */
export function rod(
  parent: THREE.Object3D,
  color: number,
  r: number,
  length: number,
  x: number,
  y: number,
  z: number,
  axis: 'x' | 'z' = 'x',
): THREE.Mesh {
  const mesh = cyl(parent, color, r, length, x, y - length / 2, z, 8);
  if (axis === 'x') mesh.rotation.z = Math.PI / 2;
  else mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

/** A cone of radius r and height h whose base centre is at (x, y, z). */
export function cone(parent: THREE.Object3D, color: number, r: number, h: number, x = 0, y = 0, z = 0, sides = 10): THREE.Mesh {
  let geometry = cones.get(sides);
  if (!geometry) {
    geometry = new THREE.ConeGeometry(1, 1, sides);
    cones.set(sides, geometry);
  }
  const mesh = new THREE.Mesh(geometry, mat(color));
  mesh.scale.set(r, h, r);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = opacityOf(mesh) >= 1;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** A sphere of radius r centred at (x, y, z). */
export function ball(parent: THREE.Object3D, color: number, r: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(UNIT_SPHERE, mat(color));
  mesh.scale.set(r, r, r);
  mesh.position.set(x, y, z);
  mesh.castShadow = opacityOf(mesh) >= 1;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Four legs under a rectangle of w x d, each `h` tall. */
export function legs(parent: THREE.Object3D, color: number, w: number, d: number, h: number, thick = 0.07, y = 0): void {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(parent, color, thick, h, thick, (sx * (w - thick)) / 2, y, (sz * (d - thick)) / 2);
    }
  }
}

function opacityOf(mesh: THREE.Mesh): number {
  return (mesh.material as THREE.Material).opacity;
}
