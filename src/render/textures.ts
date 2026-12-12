import * as THREE from 'three';
import type { FloorType } from '../sim/world/types.ts';
import { FLOOR_COLORS } from './palette.ts';

/**
 * Procedural textures, painted on a canvas when the game starts. No image
 * files. Each is seamless, so it can repeat across the floor.
 */
const SIZE = 256;

/** A small seeded generator, so the textures look the same every time. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** Lightens (amount > 0) or darkens a colour. */
function shade(color: number, amount: number): string {
  const f = (c: number): number => Math.max(0, Math.min(255, Math.round(c + amount * 255)));
  return `rgb(${f((color >> 16) & 255)}, ${f((color >> 8) & 255)}, ${f(color & 255)})`;
}

function canvas(): { el: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const el = document.createElement('canvas');
  el.width = SIZE;
  el.height = SIZE;
  return { el, ctx: el.getContext('2d')! };
}

function finish(el: HTMLCanvasElement, tilesAcross: number): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(el);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  // UVs are in tiles; a texture that spans several tiles repeats less often.
  texture.repeat.set(1 / tilesAcross, 1 / tilesAcross);
  return texture;
}

/** Speckles that wrap round the edges. */
function speckle(ctx: CanvasRenderingContext2D, rnd: () => number, count: number, base: number, spread: number, maxSize: number): void {
  for (let i = 0; i < count; i++) {
    const x = rnd() * SIZE;
    const y = rnd() * SIZE;
    const s = 1 + rnd() * maxSize;
    ctx.fillStyle = shade(base, (rnd() - 0.5) * spread);
    for (const ox of [0, SIZE, -SIZE]) for (const oy of [0, SIZE, -SIZE]) ctx.fillRect(x + ox, y + oy, s, s);
  }
}

/** Floorboards running across, with staggered joints and a little grain. */
function boards(base: number, rows: number, seed: number): HTMLCanvasElement {
  const { el, ctx } = canvas();
  const rnd = random(seed);
  const h = SIZE / rows;
  for (let row = 0; row < rows; row++) {
    const y = row * h;
    // Two or three boards per row, the joints never lining up.
    const first = rnd() * SIZE;
    const cuts = [first, (first + SIZE * (0.4 + rnd() * 0.2)) % SIZE].sort((a, b) => a - b);
    const spans: [number, number][] = [
      [cuts[0]!, cuts[1]!],
      [cuts[1]!, cuts[0]! + SIZE],
    ];
    for (const [from, to] of spans) {
      ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.09);
      for (const ox of [0, -SIZE]) ctx.fillRect(from + ox, y, to - from, h);
      // Grain: thin streaks along the board.
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = shade(base, -0.03 - rnd() * 0.05);
        const gy = y + 2 + rnd() * (h - 4);
        const gx = from + rnd() * (to - from);
        const len = 20 + rnd() * 70;
        for (const ox of [0, -SIZE, SIZE]) ctx.fillRect(gx + ox, gy, len, 1);
      }
      ctx.fillStyle = shade(base, -0.2);
      for (const ox of [0, -SIZE]) ctx.fillRect(from + ox, y, 2, h);
    }
    ctx.fillStyle = shade(base, -0.22);
    ctx.fillRect(0, y, SIZE, 2);
  }
  return el;
}

/** Square ceramic tiles with grout. */
function ceramic(base: number, perSide: number, seed: number): HTMLCanvasElement {
  const { el, ctx } = canvas();
  const rnd = random(seed);
  const s = SIZE / perSide;
  ctx.fillStyle = shade(base, -0.2);
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < perSide; i++) {
    for (let j = 0; j < perSide; j++) {
      const tone = (rnd() - 0.5) * 0.06 + ((i + j) % 2 === 0 ? 0.015 : -0.015);
      ctx.fillStyle = shade(base, tone);
      ctx.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      // A soft highlight along the top and left edge.
      ctx.fillStyle = shade(base, tone + 0.05);
      ctx.fillRect(i * s + 2, j * s + 2, s - 4, 2);
      ctx.fillRect(i * s + 2, j * s + 2, 2, s - 4);
    }
  }
  return el;
}

function carpet(base: number, seed: number): HTMLCanvasElement {
  const { el, ctx } = canvas();
  const rnd = random(seed);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, SIZE, SIZE);
  speckle(ctx, rnd, 9000, base, 0.1, 1.5);
  return el;
}

function mottled(base: number, seed: number, spread: number, blobs: number, grit = 5000): HTMLCanvasElement {
  const { el, ctx } = canvas();
  const rnd = random(seed);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Large soft patches, then fine grit.
  for (let i = 0; i < blobs; i++) {
    const x = rnd() * SIZE;
    const y = rnd() * SIZE;
    const r = 14 + rnd() * 36;
    ctx.fillStyle = shade(base, (rnd() - 0.5) * spread);
    ctx.globalAlpha = 0.35;
    for (const ox of [0, SIZE, -SIZE]) {
      for (const oy of [0, SIZE, -SIZE]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
  speckle(ctx, rnd, grit, base, spread, 1.5);
  return el;
}

function grass(base: number, seed: number): HTMLCanvasElement {
  const el = mottled(base, seed, 0.1, 40);
  const ctx = el.getContext('2d')!;
  const rnd = random(seed + 1);
  // Blades: short strokes in lighter and darker greens.
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * SIZE;
    const y = rnd() * SIZE;
    ctx.strokeStyle = shade(base, (rnd() - 0.4) * 0.16);
    ctx.lineWidth = 1;
    const dx = (rnd() - 0.5) * 3;
    const len = 3 + rnd() * 4;
    for (const ox of [0, SIZE, -SIZE]) {
      for (const oy of [0, SIZE, -SIZE]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + dx, y + oy - len);
        ctx.stroke();
      }
    }
  }
  return el;
}

function gravel(base: number, seed: number): HTMLCanvasElement {
  const el = mottled(base, seed, 0.08, 20);
  const ctx = el.getContext('2d')!;
  const rnd = random(seed + 1);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * SIZE;
    const y = rnd() * SIZE;
    const r = 1 + rnd() * 2.5;
    ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.22);
    for (const ox of [0, SIZE, -SIZE]) {
      for (const oy of [0, SIZE, -SIZE]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return el;
}

const floorCache = new Map<FloorType, THREE.Texture>();

/** The texture of a floor type. UVs are expected in tiles. */
export function floorTexture(type: FloorType): THREE.Texture {
  let texture = floorCache.get(type);
  if (texture) return texture;
  const base = FLOOR_COLORS[type];
  switch (type) {
    case 'wood':
      texture = finish(boards(base, 8, 11), 2);
      break;
    case 'planks':
      texture = finish(boards(base, 5, 23), 2);
      break;
    case 'tile':
      texture = finish(ceramic(base, 4, 31), 2);
      break;
    case 'carpet':
      texture = finish(carpet(base, 41), 2);
      break;
    case 'stone':
      texture = finish(ceramic(base, 2, 53), 2);
      break;
    case 'concrete':
      texture = finish(mottled(base, 61, 0.07, 30), 3);
      break;
    case 'grass':
      texture = finish(grass(base, 71), 4);
      break;
    case 'path':
      texture = finish(gravel(base, 83), 3);
      break;
  }
  floorCache.set(type, texture);
  return texture;
}

let plaster: THREE.Texture | null = null;

/** Slightly uneven plaster for walls. Multiplies the wall colour. */
export function plasterTexture(): THREE.Texture {
  // Soft patches only: fine grit on a wall shimmers when seen from afar.
  if (!plaster) plaster = finish(mottled(0xf2eee6, 97, 0.09, 30, 0), 1);
  return plaster;
}

let woodGrain: THREE.Texture | null = null;

/** Long streaks along the wood, with no joints: furniture is not built of floorboards. */
function grain(base: number, seed: number): HTMLCanvasElement {
  const { el, ctx } = canvas();
  const rnd = random(seed);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 150; i++) {
    const y = Math.floor(rnd() * SIZE);
    const x = rnd() * SIZE;
    const len = 60 + rnd() * 180;
    ctx.fillStyle = shade(base, -0.02 - rnd() * 0.07);
    for (const ox of [0, -SIZE]) ctx.fillRect(x + ox, y, len, 1 + Math.floor(rnd() * 2));
  }
  return el;
}

/** A pale wood grain that multiplies a furniture colour. */
export function grainTexture(): THREE.Texture {
  if (!woodGrain) woodGrain = finish(grain(0xf6f2ea, 107), 1);
  return woodGrain;
}
