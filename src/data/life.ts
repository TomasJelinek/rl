import type { LifeData } from '../sim/family/week.ts';

/**
 * The Novaks' week (docs/design.md sections 10 and 10.1): who works where and
 * when, what comes in and what goes out, and what the family does together.
 * Hours are hours of the day; weekdays count from Monday, 0.
 */
export const NOVAK_LIFE: LifeData = {
  // The garden path, at the edge of the lot.
  exit: { level: 0, x: 8, y: 17 },
  jobs: {
    Viktor: { kind: 'work', place: 'the garage', hours: { 0: [8, 16.5], 1: [8, 16.5], 2: [8, 16.5], 3: [8, 16.5], 4: [8, 15] }, wage: 420, stress: 6 },
    // Shifts: two early ones, two late ones, and Wednesday at home.
    Hana: { kind: 'work', place: 'the hospital', hours: { 0: [7, 15], 1: [7, 15], 3: [13, 21], 4: [13, 21] }, wage: 380, stress: 10 },
    Ema: { kind: 'school', place: 'school', hours: { 0: [8, 15], 1: [8, 15], 2: [8, 14], 3: [8, 15], 4: [8, 13.5] }, stress: 6 },
    Tom: { kind: 'school', place: 'school', hours: { 0: [8, 13], 1: [8, 13], 2: [8, 12.5], 3: [8, 13], 4: [8, 12.5] }, stress: 3 },
  },
  bank: 900,
  bills: 320,
  pocketMoney: { Ema: 10, Tom: 5 },
  foodPrice: 3,
  rituals: [
    { id: 'dinner', name: 'dinner', kind: 'meal', days: [0, 1, 2, 3, 4, 5, 6], at: 18.5, minutes: 45 },
    { id: 'film', name: 'film night', kind: 'film', days: [5], at: 20, minutes: 75 },
    { id: 'breakfast', name: 'Sunday breakfast', kind: 'meal', days: [6], at: 9, minutes: 45 },
  ],
  director: 0.5,
};
