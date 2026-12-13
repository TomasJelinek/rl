import * as THREE from 'three';
import { ball, box, cone, cyl, legs, rod } from './build.ts';

/**
 * Procedural furniture: one function per object type (docs/design.md section 3).
 *
 * Each model is built around the centre of its footprint, standing on y = 0,
 * with its front towards +z. One tile is one unit; a person is about 1.5 tall.
 */
type Builder = (g: THREE.Group) => void;

const WOOD = 0x9a6b3f;
const WOOD_DARK = 0x6e4a2a;
const WOOD_LIGHT = 0xc79a63;
const WHITE = 0xece6d8;
const STEEL = 0xb9bec2;
const DARK = 0x2b2b30;
const CREAM = 0xe6d7b5;

/** A kitchen base unit with a worktop, used under several appliances. */
function baseUnit(g: THREE.Group, front = WOOD_LIGHT): void {
  box(g, front, 0.96, 0.78, 0.86, 0, 0, -0.05);
  box(g, CREAM, 1.0, 0.07, 0.92, 0, 0.78, -0.04);
  box(g, WOOD_DARK, 0.3, 0.03, 0.02, 0, 0.6, 0.39);
}

const BUILDERS: Record<string, Builder> = {
  // --- Kitchen -------------------------------------------------------------
  fridge(g) {
    box(g, WHITE, 0.84, 1.7, 0.78, 0, 0, -0.06);
    box(g, 0xcfc8b8, 0.84, 0.02, 0.02, 0, 1.1, 0.34);
    box(g, STEEL, 0.04, 0.4, 0.04, -0.3, 1.2, 0.35);
    box(g, STEEL, 0.04, 0.5, 0.04, -0.3, 0.45, 0.35);
  },
  stove(g) {
    box(g, WHITE, 0.92, 0.82, 0.86, 0, 0, -0.05);
    box(g, DARK, 0.92, 0.04, 0.86, 0, 0.82, -0.05);
    for (const [x, z] of [
      [-0.22, -0.25],
      [0.22, -0.25],
      [-0.22, 0.15],
      [0.22, 0.15],
    ] as const) {
      cyl(g, 0x55555c, 0.13, 0.03, x, 0.86, z, 8);
    }
    cyl(g, 0xb04a3a, 0.14, 0.14, 0.22, 0.89, 0.15, 8);
    box(g, DARK, 0.6, 0.06, 0.02, 0, 0.7, 0.39);
  },
  oven(g) {
    box(g, WHITE, 0.92, 0.86, 0.86, 0, 0, -0.05);
    box(g, DARK, 0.66, 0.4, 0.03, 0, 0.2, 0.38);
    box(g, STEEL, 0.6, 0.04, 0.05, 0, 0.66, 0.4);
    box(g, CREAM, 0.96, 0.05, 0.9, 0, 0.86, -0.04);
  },
  microwave(g) {
    baseUnit(g);
    box(g, 0xd4d4d0, 0.62, 0.32, 0.42, 0, 0.85, -0.1);
    box(g, DARK, 0.4, 0.22, 0.02, -0.08, 0.9, 0.12);
  },
  sink(g) {
    baseUnit(g, WHITE);
    box(g, STEEL, 0.6, 0.03, 0.5, 0, 0.84, -0.05);
    box(g, 0x7fa6b8, 0.5, 0.02, 0.4, 0, 0.855, -0.05);
    box(g, STEEL, 0.05, 0.22, 0.05, 0, 0.85, -0.36);
    box(g, STEEL, 0.05, 0.05, 0.2, 0, 1.04, -0.28);
  },
  dishwasher(g) {
    box(g, 0xd6dadc, 0.92, 0.8, 0.86, 0, 0, -0.05);
    box(g, 0x9aa1a6, 0.92, 0.1, 0.02, 0, 0.68, 0.385);
    box(g, STEEL, 0.5, 0.03, 0.04, 0, 0.6, 0.4);
    box(g, CREAM, 1.0, 0.07, 0.92, 0, 0.8, -0.04);
  },
  coffee_machine(g) {
    baseUnit(g);
    box(g, 0x8f2f2a, 0.34, 0.42, 0.32, -0.1, 0.85, -0.15);
    box(g, DARK, 0.34, 0.05, 0.36, -0.1, 0.85, -0.13);
    cyl(g, WHITE, 0.07, 0.1, -0.1, 0.9, 0.02, 8);
    cyl(g, WHITE, 0.07, 0.1, 0.28, 0.85, -0.1, 8);
  },
  counter(g) {
    baseUnit(g);
    box(g, 0xc2a36b, 0.36, 0.03, 0.26, 0.1, 0.85, -0.05);
    cyl(g, 0xcc5a3a, 0.08, 0.1, -0.25, 0.85, -0.2, 8);
  },
  bin(g) {
    cyl(g, 0x6b7a5a, 0.26, 0.6, 0, 0, 0, 10);
    cyl(g, 0x4f5c42, 0.29, 0.06, 0, 0.6, 0, 10);
  },

  // --- Dining room ---------------------------------------------------------
  dining_table(g) {
    box(g, WOOD, 2.6, 0.08, 1.5, 0, 0.7, 0);
    legs(g, WOOD_DARK, 2.4, 1.3, 0.7, 0.1);
    cyl(g, 0xd9c9a6, 0.2, 0.03, 0, 0.78, 0, 10);
    cyl(g, 0x9c5b6e, 0.07, 0.2, 0, 0.8, 0, 8);
    ball(g, 0xe8b84a, 0.09, 0.02, 1.06, 0);
    ball(g, 0xd9667a, 0.08, -0.07, 1.0, 0.03);
  },
  chair(g) {
    box(g, WOOD_LIGHT, 0.46, 0.06, 0.46, 0, 0.42, 0);
    legs(g, WOOD_DARK, 0.44, 0.44, 0.42, 0.06);
    box(g, WOOD_LIGHT, 0.46, 0.5, 0.06, 0, 0.48, -0.2);
  },
  sideboard(g) {
    box(g, WOOD_DARK, 1.9, 0.82, 0.5, 0, 0, -0.2);
    box(g, WOOD, 1.96, 0.05, 0.56, 0, 0.82, -0.2);
    for (const x of [-0.62, 0, 0.62]) box(g, WOOD, 0.56, 0.6, 0.02, x, 0.12, 0.06);
    cyl(g, 0x5a8f8a, 0.1, 0.26, -0.5, 0.87, -0.2, 8);
    box(g, 0xd9c7a3, 0.3, 0.22, 0.04, 0.4, 0.87, -0.3);
  },
  liquor_cabinet(g) {
    box(g, WOOD_DARK, 0.86, 1.6, 0.46, 0, 0, -0.22);
    box(g, 0x86a8b0, 0.7, 0.8, 0.02, 0, 0.7, 0.02);
    const bottles = [0x3f7a4a, 0xb8862f, 0x8a2f2f, 0x2f4f8a];
    bottles.forEach((color, i) => cyl(g, color, 0.05, 0.26, -0.24 + i * 0.16, 0.8, -0.1, 6));
    box(g, 0xcaa24a, 0.06, 0.08, 0.03, 0, 0.5, 0.03);
  },

  // --- Living room ---------------------------------------------------------
  sofa(g) {
    const fabric = 0xb5533c;
    const dark = 0x8f3f2e;
    box(g, dark, 2.8, 0.36, 0.8, 0, 0.08, -0.05);
    box(g, dark, 2.8, 0.5, 0.22, 0, 0.44, -0.34);
    box(g, dark, 0.22, 0.3, 0.8, -1.29, 0.44, -0.05);
    box(g, dark, 0.22, 0.3, 0.8, 1.29, 0.44, -0.05);
    for (const x of [-0.84, 0, 0.84]) box(g, fabric, 0.8, 0.12, 0.56, x, 0.44, 0.05);
    box(g, 0xe2c26a, 0.34, 0.3, 0.14, -0.9, 0.56, -0.16);
  },
  armchair(g) {
    const fabric = 0x4f7a6b;
    const dark = 0x3c5f53;
    box(g, dark, 0.9, 0.36, 0.8, 0, 0.08, -0.04);
    box(g, dark, 0.9, 0.52, 0.2, 0, 0.44, -0.34);
    box(g, dark, 0.16, 0.26, 0.8, -0.37, 0.44, -0.04);
    box(g, dark, 0.16, 0.26, 0.8, 0.37, 0.44, -0.04);
    box(g, fabric, 0.56, 0.12, 0.56, 0, 0.44, 0.05);
  },
  tv(g) {
    box(g, WOOD_DARK, 1.7, 0.4, 0.42, 0, 0, -0.22);
    box(g, DARK, 0.3, 0.08, 0.2, 0, 0.4, -0.22);
    box(g, DARK, 1.5, 0.84, 0.07, 0, 0.48, -0.22);
    box(g, 0x4a7fa8, 1.38, 0.72, 0.02, 0, 0.54, -0.18);
  },
  game_console(g) {
    box(g, WOOD_DARK, 0.8, 0.3, 0.42, 0, 0, -0.22);
    box(g, DARK, 0.44, 0.08, 0.3, -0.08, 0.3, -0.22);
    box(g, 0x58c06a, 0.04, 0.02, 0.02, 0.08, 0.34, -0.06);
    box(g, 0x7a7f8a, 0.16, 0.05, 0.1, -0.14, 0, 0.14);
    box(g, 0xb05050, 0.16, 0.05, 0.1, 0.18, 0, 0.2);
  },
  bookshelf(g) {
    box(g, WOOD_DARK, 1.9, 1.9, 0.06, 0, 0, -0.44);
    box(g, WOOD, 0.06, 1.9, 0.4, -0.92, 0, -0.24);
    box(g, WOOD, 0.06, 1.9, 0.4, 0.92, 0, -0.24);
    const colors = [0xa8433a, 0x3f6f8f, 0xd9b44a, 0x4f7a4f, 0x7a4f8a, 0xc9783a, 0xe6d7b5];
    for (let shelf = 0; shelf < 5; shelf++) {
      const y = shelf * 0.44;
      box(g, WOOD, 1.8, 0.05, 0.4, 0, y, -0.24);
      if (shelf === 4) continue;
      let x = -0.84;
      let i = shelf * 3;
      while (x < 0.78) {
        const w = 0.07 + ((i * 7) % 5) * 0.012;
        const h = 0.26 + ((i * 5) % 4) * 0.03;
        // Leave a gap now and then, like a real shelf.
        if ((i * 11 + shelf) % 9 !== 0) box(g, colors[i % colors.length]!, w, h, 0.28, x + w / 2, y + 0.05, -0.22);
        x += w + 0.012;
        i++;
      }
    }
  },
  vase(g) {
    // A tall blue vase on a slim stand, with a few dried stems.
    box(g, WOOD_DARK, 0.36, 0.62, 0.36, 0, 0, -0.22);
    box(g, WOOD, 0.44, 0.04, 0.44, 0, 0.62, -0.22);
    cyl(g, 0x3f6f9f, 0.1, 0.06, 0, 0.66, -0.22, 10);
    cyl(g, 0x4a86b8, 0.16, 0.26, 0, 0.72, -0.22, 10);
    cyl(g, 0x3f6f9f, 0.08, 0.14, 0, 0.98, -0.22, 10);
    cyl(g, 0xe6d7b5, 0.1, 0.03, 0, 1.12, -0.22, 10);
    for (const [x, z, h] of [[-0.04, -0.2, 0.34], [0.05, -0.24, 0.42], [0, -0.26, 0.28]] as const) box(g, 0x8a7a4a, 0.015, h, 0.015, x, 1.14, z);
  },
  stereo(g) {
    box(g, WOOD_DARK, 0.5, 0.5, 0.4, 0, 0, -0.24);
    box(g, DARK, 0.42, 0.14, 0.34, 0, 0.5, -0.24);
    box(g, 0x58c06a, 0.2, 0.03, 0.01, 0, 0.56, -0.065);
    for (const x of [-0.37, 0.37]) {
      box(g, DARK, 0.2, 0.95, 0.26, x, 0, -0.28);
      cyl(g, 0x55555c, 0.07, 0.02, x, 0.66, -0.14, 8).rotation.x = Math.PI / 2;
      cyl(g, 0x55555c, 0.05, 0.02, x, 0.36, -0.14, 8).rotation.x = Math.PI / 2;
    }
  },

  // --- Bathroom ------------------------------------------------------------
  toilet(g) {
    box(g, WHITE, 0.5, 0.42, 0.2, 0, 0.36, -0.36);
    cyl(g, WHITE, 0.2, 0.36, 0, 0, -0.06, 10);
    cyl(g, 0xd9d2c2, 0.24, 0.05, 0, 0.36, -0.06, 10);
    box(g, STEEL, 0.08, 0.03, 0.05, 0.14, 0.78, -0.36);
  },
  shower(g) {
    box(g, WHITE, 0.94, 0.08, 0.94);
    box(g, 0xa9cdd6, 0.94, 1.8, 0.04, 0, 0.08, -0.45, 0.45);
    box(g, 0xa9cdd6, 0.04, 1.8, 0.94, -0.45, 0.08, 0, 0.45);
    box(g, STEEL, 0.04, 1.7, 0.04, 0.4, 0.08, -0.4);
    box(g, STEEL, 0.04, 0.04, 0.3, 0.4, 1.74, -0.27);
    cyl(g, STEEL, 0.09, 0.04, 0.4, 1.68, -0.14, 8);
  },
  bathtub(g) {
    box(g, WHITE, 1.9, 0.56, 0.88, 0, 0, -0.03);
    box(g, 0x8fc3d4, 1.66, 0.02, 0.64, 0, 0.565, -0.03);
    box(g, STEEL, 0.05, 0.16, 0.05, -0.86, 0.56, -0.03);
    box(g, STEEL, 0.14, 0.05, 0.05, -0.8, 0.7, -0.03);
    ball(g, 0xe8c84a, 0.07, 0.4, 0.62, 0.05);
  },
  mirror(g) {
    box(g, WOOD_DARK, 0.6, 0.06, 0.34, 0, 0, -0.3);
    box(g, WOOD_DARK, 0.62, 1.6, 0.06, 0, 0.06, -0.34);
    box(g, 0xb9dbe4, 0.5, 1.44, 0.02, 0, 0.14, -0.3);
  },

  // --- Bedrooms and study --------------------------------------------------
  double_bed(g) {
    box(g, WOOD_DARK, 1.9, 0.28, 1.92, 0, 0, 0);
    box(g, WOOD_DARK, 1.9, 0.9, 0.1, 0, 0, -0.93);
    box(g, WHITE, 1.8, 0.2, 1.78, 0, 0.28, 0.02);
    box(g, 0x4f6f9a, 1.84, 0.12, 1.2, 0, 0.42, 0.33);
    box(g, 0x6f8fb8, 1.84, 0.04, 0.2, 0, 0.54, -0.2);
    box(g, 0xf4efe2, 0.7, 0.12, 0.4, -0.45, 0.48, -0.6);
    box(g, 0xf4efe2, 0.7, 0.12, 0.4, 0.45, 0.48, -0.6);
  },
  bed(g) {
    box(g, WOOD, 0.92, 0.28, 1.92, 0, 0, 0);
    box(g, WOOD, 0.92, 0.8, 0.1, 0, 0, -0.93);
    box(g, WHITE, 0.84, 0.2, 1.78, 0, 0.28, 0.02);
    box(g, 0x5a9a7a, 0.88, 0.12, 1.2, 0, 0.42, 0.33);
    box(g, 0x7fb89a, 0.88, 0.04, 0.2, 0, 0.54, -0.2);
    box(g, 0xf4efe2, 0.6, 0.12, 0.4, 0, 0.48, -0.6);
  },
  wardrobe(g) {
    box(g, WOOD, 1.9, 2.0, 0.56, 0, 0, -0.19);
    box(g, WOOD_DARK, 0.02, 1.84, 0.02, 0, 0.08, 0.1);
    box(g, WOOD_DARK, 1.96, 0.06, 0.6, 0, 2.0, -0.19);
    box(g, 0xcaa24a, 0.04, 0.16, 0.04, -0.1, 0.95, 0.11);
    box(g, 0xcaa24a, 0.04, 0.16, 0.04, 0.1, 0.95, 0.11);
  },
  dresser(g) {
    box(g, WOOD, 1.8, 0.8, 0.5, 0, 0, -0.2);
    box(g, WOOD_DARK, 1.86, 0.05, 0.54, 0, 0.8, -0.2);
    for (const y of [0.1, 0.34, 0.58]) {
      box(g, WOOD_LIGHT, 1.66, 0.18, 0.02, 0, y, 0.06);
      box(g, 0xcaa24a, 0.2, 0.03, 0.03, -0.4, y + 0.08, 0.08);
      box(g, 0xcaa24a, 0.2, 0.03, 0.03, 0.4, y + 0.08, 0.08);
    }
    box(g, 0x7a9f8a, 0.24, 0.3, 0.04, 0.5, 0.85, -0.3);
    cyl(g, 0xd9b8a0, 0.08, 0.14, -0.5, 0.85, -0.2, 8);
  },
  computer_desk(g) {
    box(g, WOOD_LIGHT, 1.86, 0.06, 0.72, 0, 0.68, -0.1);
    box(g, WOOD, 0.06, 0.68, 0.7, -0.9, 0, -0.1);
    box(g, WOOD, 0.06, 0.68, 0.7, 0.9, 0, -0.1);
    box(g, WOOD, 1.8, 0.4, 0.04, 0, 0.28, -0.43);
    // Monitor, keyboard, mouse, tower.
    box(g, DARK, 0.16, 0.14, 0.12, -0.2, 0.74, -0.3);
    box(g, DARK, 0.7, 0.44, 0.05, -0.2, 0.84, -0.3);
    box(g, 0x6fb4d6, 0.62, 0.36, 0.02, -0.2, 0.88, -0.27);
    box(g, 0xd4d4d0, 0.44, 0.03, 0.16, -0.2, 0.74, 0.02);
    box(g, 0xd4d4d0, 0.07, 0.03, 0.1, 0.16, 0.74, 0.02);
    box(g, 0x3a3a42, 0.2, 0.44, 0.44, 0.66, 0.74, -0.2);
    box(g, 0xe8c84a, 0.2, 0.24, 0.02, 0.5, 0.74, 0.0);
  },
  guitar(g) {
    // A guitar on its stand.
    box(g, DARK, 0.4, 0.04, 0.3, 0, 0, -0.15);
    box(g, DARK, 0.04, 0.5, 0.04, 0, 0.04, -0.25);
    const body = cyl(g, 0xc8792f, 0.2, 0.08, 0, 0.42, -0.14, 12);
    body.rotation.x = Math.PI / 2 - 0.2;
    const top = cyl(g, 0xc8792f, 0.14, 0.08, 0, 0.68, -0.2, 12);
    top.rotation.x = Math.PI / 2 - 0.2;
    box(g, WOOD_DARK, 0.06, 0.6, 0.04, 0, 0.75, -0.26);
    box(g, DARK, 0.1, 0.12, 0.04, 0, 1.35, -0.3);
  },
  shoe_rack(g) {
    box(g, WOOD, 0.8, 0.04, 0.36, 0, 0.12, -0.25);
    box(g, WOOD, 0.8, 0.04, 0.36, 0, 0.42, -0.25);
    for (const x of [-0.38, 0.38]) box(g, WOOD_DARK, 0.04, 0.5, 0.36, x, 0, -0.25);
    // Trainers on top, boots below.
    box(g, 0xe85d75, 0.14, 0.09, 0.26, -0.2, 0.46, -0.24);
    box(g, 0xe85d75, 0.14, 0.09, 0.26, 0.0, 0.46, -0.24);
    box(g, 0x4a4038, 0.15, 0.16, 0.26, 0.2, 0.16, -0.24);
    box(g, 0x2f6f4f, 0.14, 0.1, 0.24, -0.15, 0.16, -0.24);
  },
  toys(g) {
    box(g, 0xd9534a, 0.2, 0.2, 0.2, -0.2, 0, -0.15);
    box(g, 0x4a8fd9, 0.2, 0.2, 0.2, 0.02, 0, -0.2);
    box(g, 0xe8c84a, 0.2, 0.2, 0.2, -0.1, 0.2, -0.17);
    ball(g, 0x58c06a, 0.13, 0.24, 0.13, 0.18);
    box(g, 0x9a6b3f, 0.34, 0.1, 0.16, -0.18, 0, 0.22);
    cyl(g, DARK, 0.05, 0.04, -0.3, 0.02, 0.31, 8).rotation.x = Math.PI / 2;
    cyl(g, DARK, 0.05, 0.04, -0.06, 0.02, 0.31, 8).rotation.x = Math.PI / 2;
  },
  poster(g) {
    box(g, 0xf0e6cf, 0.72, 0.96, 0.02, 0, 0.9, -0.41);
    box(g, 0x2f4f7a, 0.64, 0.5, 0.02, 0, 1.3, -0.4);
    ball(g, 0xe8a84a, 0.14, 0.1, 1.56, -0.39).scale.z = 0.02;
    box(g, 0xb8433a, 0.5, 0.08, 0.02, 0, 1.08, -0.4);
    box(g, 0x3a3a42, 0.36, 0.05, 0.02, 0, 0.98, -0.4);
  },

  // --- Cellar --------------------------------------------------------------
  washing_machine(g) {
    box(g, WHITE, 0.86, 0.86, 0.82, 0, 0, -0.06);
    cyl(g, STEEL, 0.25, 0.04, 0, 0.42, 0.36, 12).rotation.x = Math.PI / 2;
    cyl(g, 0x5f8fa8, 0.19, 0.02, 0, 0.42, 0.385, 12).rotation.x = Math.PI / 2;
    box(g, 0x9aa1a6, 0.8, 0.1, 0.02, 0, 0.74, 0.355);
    box(g, 0xd9534a, 0.06, 0.05, 0.02, 0.3, 0.765, 0.37);
  },
  workbench(g) {
    box(g, WOOD, 1.9, 0.1, 0.74, 0, 0.76, -0.1);
    legs(g, WOOD_DARK, 1.8, 0.66, 0.76, 0.1);
    box(g, WOOD_DARK, 1.7, 0.05, 0.6, 0, 0.2, -0.1);
    box(g, 0xb9a27a, 1.9, 0.8, 0.04, 0, 0.9, -0.46);
    // Tools on the board and the bench.
    box(g, 0xd9534a, 0.06, 0.34, 0.03, -0.6, 1.2, -0.43);
    box(g, STEEL, 0.2, 0.08, 0.03, -0.6, 1.5, -0.43);
    box(g, STEEL, 0.05, 0.4, 0.03, -0.2, 1.15, -0.43);
    box(g, 0xe8c84a, 0.3, 0.06, 0.03, 0.3, 1.3, -0.43);
    box(g, 0x4a8fd9, 0.3, 0.14, 0.2, 0.6, 0.86, -0.1);
    box(g, 0x7a7f8a, 0.24, 0.2, 0.24, -0.7, 0.86, -0.15);
  },
  storage_shelves(g) {
    const metal = 0x7f858c;
    for (const x of [-0.9, 0.9]) {
      for (const z of [-0.42, -0.04]) box(g, metal, 0.05, 1.8, 0.05, x, 0, z);
    }
    const stuff = [0xb98a5a, 0xa8433a, 0x4f7a4f, 0xc9b27a, 0x3f6f8f];
    for (let shelf = 0; shelf < 4; shelf++) {
      const y = 0.15 + shelf * 0.5;
      box(g, metal, 1.86, 0.04, 0.44, 0, y, -0.23);
      for (let i = 0; i < 3; i++) {
        const color = stuff[(shelf * 3 + i) % stuff.length]!;
        const h = 0.2 + ((shelf + i) % 3) * 0.07;
        if ((shelf + i) % 4 === 3) cyl(g, color, 0.12, h, -0.56 + i * 0.56, y + 0.04, -0.23, 8);
        else box(g, color, 0.4, h, 0.32, -0.56 + i * 0.56, y + 0.04, -0.23);
      }
    }
  },
  weights(g) {
    box(g, 0x3a3a42, 1.2, 0.1, 0.36, 0, 0.36, -0.1);
    legs(g, 0x55555c, 1.1, 0.3, 0.36, 0.06);
    for (const x of [-0.7, 0.7]) box(g, 0x55555c, 0.06, 0.95, 0.06, x, 0, -0.38);
    rod(g, STEEL, 0.025, 1.86, 0, 0.95, -0.38, 'x');
    for (const x of [-0.84, 0.84]) {
      rod(g, DARK, 0.2, 0.07, x, 0.95, -0.38, 'x');
      rod(g, 0xb04a3a, 0.15, 0.05, x + Math.sign(x) * 0.07, 0.95, -0.38, 'x');
    }
    rod(g, DARK, 0.09, 0.3, -0.55, 0.09, 0.3, 'x');
    rod(g, DARK, 0.09, 0.3, 0.55, 0.09, 0.3, 'x');
  },
  boiler(g) {
    cyl(g, 0xcfc8b4, 0.36, 1.45, 0, 0.1, -0.08, 12);
    cyl(g, 0x7f858c, 0.38, 0.1, 0, 0, -0.08, 12);
    cyl(g, 0xb86a3a, 0.04, 0.5, -0.14, 1.55, -0.08, 6);
    cyl(g, 0xb86a3a, 0.04, 0.5, 0.14, 1.55, -0.08, 6);
    box(g, 0xb04a3a, 0.2, 0.16, 0.04, 0, 0.7, 0.28);
    box(g, 0xe8c84a, 0.05, 0.05, 0.02, 0.04, 0.76, 0.3);
  },

  // --- Garden --------------------------------------------------------------
  bench(g) {
    const green = 0x5f8a5a;
    for (const z of [-0.14, 0.02, 0.18]) box(g, green, 1.8, 0.05, 0.13, 0, 0.42, z);
    for (const y of [0.6, 0.78]) box(g, green, 1.8, 0.12, 0.05, 0, y, -0.24);
    for (const x of [-0.8, 0.8]) {
      box(g, DARK, 0.06, 0.42, 0.46, x, 0, 0);
      box(g, DARK, 0.06, 0.5, 0.06, x, 0.42, -0.24);
    }
  },
  grill(g) {
    for (const [x, z] of [
      [-0.2, -0.16],
      [0.2, -0.16],
      [0, 0.22],
    ] as const) {
      box(g, DARK, 0.04, 0.6, 0.04, x, 0, z);
    }
    cyl(g, DARK, 0.36, 0.22, 0, 0.6, 0, 12);
    cyl(g, 0x8a8f96, 0.33, 0.02, 0, 0.82, 0, 12);
    box(g, 0xb86a3a, 0.2, 0.05, 0.1, -0.08, 0.84, 0.05);
    box(g, 0xb86a3a, 0.2, 0.05, 0.1, 0.12, 0.84, -0.1);
  },
  flower_bed(g) {
    box(g, 0x8a6a4a, 1.92, 0.2, 0.9, 0, 0, 0);
    box(g, 0x4f3828, 1.8, 0.04, 0.78, 0, 0.2, 0);
    const petals = [0xd9534a, 0xe8c84a, 0xd98ab8, 0xf0e6cf, 0x9a6fd0];
    for (let i = 0; i < 10; i++) {
      const x = -0.78 + (i % 5) * 0.39 + (i >= 5 ? 0.12 : 0);
      const z = i < 5 ? -0.2 : 0.2;
      const h = 0.22 + ((i * 3) % 4) * 0.05;
      box(g, 0x4f8a4a, 0.04, h, 0.04, x, 0.24, z);
      box(g, 0x5fa05a, 0.14, 0.04, 0.06, x, 0.3, z);
      ball(g, petals[i % petals.length]!, 0.09, x, 0.24 + h + 0.05, z);
    }
  },
  trampoline(g) {
    cyl(g, 0x3f6f9f, 0.94, 0.09, 0, 0.42, 0, 14);
    cyl(g, DARK, 0.78, 0.02, 0, 0.5, 0, 14);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      box(g, STEEL, 0.05, 0.42, 0.05, Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86);
    }
  },
  rocket(g) {
    // Viktor's unfinished rocket on its stand.
    box(g, WOOD_DARK, 0.7, 0.12, 0.7, 0, 0, 0);
    cyl(g, 0xd9dde0, 0.26, 1.3, 0, 0.28, 0, 10);
    cone(g, 0xc0453a, 0.26, 0.5, 0, 1.58, 0, 10);
    cyl(g, 0x55555c, 0.16, 0.16, 0, 0.12, 0, 10);
    cyl(g, 0x4a8fd9, 0.1, 0.03, 0, 1.15, 0.25, 8).rotation.x = Math.PI / 2;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const fin = box(g, 0xc0453a, 0.34, 0.5, 0.04, Math.cos(a) * 0.36, 0.2, Math.sin(a) * 0.36);
      fin.rotation.y = -a;
    }
    box(g, 0x7a7f8a, 0.18, 0.1, 0.12, -0.3, 0.12, 0.3);
  },
};

/** Builds the model for one object type. Unknown types get a plain crate. */
export function buildFurniture(typeId: string, w: number, h: number): THREE.Group {
  const g = new THREE.Group();
  const builder = BUILDERS[typeId];
  if (builder) builder(g);
  else box(g, 0xb04ab0, w * 0.9, 0.6, h * 0.9);
  return g;
}
