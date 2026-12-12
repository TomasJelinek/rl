import type { PersonDef } from '../sim/agent/character.ts';

/**
 * The starter family (docs/DESIGN.md section 11). Only Viktor lives in the house
 * so far; Hana, Ema and Tom move in at step 3.
 */
export const NOVAKS: readonly PersonDef[] = [
  {
    name: 'Viktor',
    surname: 'Novak',
    age: 42,
    job: 'Car mechanic',
    bedType: 'double_bed',
    look: { shirt: 0x3f6f9f, trousers: 0x4a4038, skin: 0xe2b48c, hair: 0x4a3324, height: 1 },
    // Monday, 06:00: just out of bed.
    needs: { hunger: 45, thirst: 50, bladder: 30, bowel: 55, energy: 94, hygiene: 55, fun: 60, social: 62 },
  },
];
