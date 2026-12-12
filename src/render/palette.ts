import type { FloorType } from '../sim/world/types.ts';

/** A warm, earthy palette (docs/DESIGN.md section 2). Each floor's colour is the base of its texture. */
export const FLOOR_COLORS: Record<FloorType, number> = {
  wood: 0xb98a5a,
  planks: 0xa97a4c,
  tile: 0xd9d2bf,
  carpet: 0x8f6f7a,
  stone: 0x9a958a,
  concrete: 0x8d8a84,
  grass: 0x6f9a4f,
  path: 0xc9b58a,
};

export const BACKGROUND = 0x2a2420;
export const WALL = 0xe9dcc3;
export const FENCE = 0x8a6a4a;
export const DOOR = 0x7a4f2e;
export const DOOR_FRAME = 0x5a3a22;
export const STAIRS = 0x9a6b3f;
export const PATH_LINE = 0xfff0a0;
export const HOVER = 0xffffff;
export const TARGET = 0xffd24a;
export const SELECTED = 0x7fe0ff;
