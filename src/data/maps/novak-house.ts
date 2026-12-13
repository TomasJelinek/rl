import type { MapData } from '../../sim/world/types.ts';

/**
 * The Novak house (docs/design.md sections 3 and 11).
 *
 * The lot is 22 x 18 tiles. The house stands on x 3..14, y 3..12 and has a
 * cellar, a ground floor and an upstairs. x grows east, y grows south.
 *
 * Ground floor (K kitchen, D dining room, T toilet, H hall, S study,
 * L living room, ^ stairs up, v stairs down to the cellar):
 *
 *        x: 3 4 5 6 7 8 9 0 1 2 3 4
 *     y  3  K K K K K K D D D D D D
 *        4  K K K K K K D D D D D D
 *        5  K K K K K K D D D D D D
 *        6  K K K K K K D D D D D D
 *        7  T T H H H H H L L L L L
 *        8  T T H H H H H L L L L L
 *        9  S S S S ^ H v L L L L L
 *       10  S S S S ^ H v L L L L L
 *       11  S S S S ^ H v L L L L L
 *       12  S S S S H H H L L L L L      front door: south of (8, 12)
 *
 * Upstairs (P parents, B bathroom, E Ema, U landing, T Tom, . roof):
 *
 *        x: 3 4 5 6 7 8 9 0 1 2 3 4
 *     y  3  P P P P P B B B E E E E
 *        6  P P P P P B B B E E E E
 *        7  U U U U U U U U U U U U      stairs arrive at (7, 8)
 *        8  U U U U U U U U U U U U
 *        9  . . . . ^ . T T T T T T
 *       12  . . . . . . T T T T T T
 */
export const NOVAK_HOUSE: MapData = {
  id: 'novak-house',
  name: 'The Novak house',
  width: 22,
  height: 18,
  levels: [
    { level: -1, name: 'Cellar' },
    { level: 0, name: 'Ground floor' },
    { level: 1, name: 'Upstairs' },
  ],

  rooms: [
    // --- Ground floor. The garden is the whole lot; the house is laid on top.
    {
      id: 'garden',
      name: 'Garden',
      level: 0,
      floor: 'grass',
      outdoor: true,
      rects: [{ x: 0, y: 0, w: 22, h: 18 }],
      patches: [
        {
          // The jogging path around the lot and the path to the front door.
          floor: 'path',
          rects: [
            { x: 0, y: 0, w: 22, h: 1 },
            { x: 0, y: 17, w: 22, h: 1 },
            { x: 0, y: 0, w: 1, h: 18 },
            { x: 21, y: 0, w: 1, h: 18 },
            { x: 8, y: 13, w: 1, h: 4 },
          ],
        },
      ],
    },
    { id: 'kitchen', name: 'Kitchen', level: 0, floor: 'tile', rects: [{ x: 3, y: 3, w: 6, h: 4 }] },
    { id: 'dining', name: 'Dining room', level: 0, floor: 'wood', rects: [{ x: 9, y: 3, w: 6, h: 4 }] },
    { id: 'toilet', name: 'Toilet', level: 0, floor: 'tile', bathroom: true, rects: [{ x: 3, y: 7, w: 2, h: 2 }] },
    {
      id: 'hall',
      name: 'Hall',
      level: 0,
      floor: 'planks',
      rects: [
        { x: 5, y: 7, w: 5, h: 2 },
        { x: 7, y: 9, w: 3, h: 4 },
      ],
    },
    { id: 'study', name: 'Study', level: 0, floor: 'carpet', rects: [{ x: 3, y: 9, w: 4, h: 4 }] },
    { id: 'living', name: 'Living room', level: 0, floor: 'wood', rects: [{ x: 10, y: 7, w: 5, h: 6 }] },
    {
      id: 'shed',
      name: 'Rocket shed',
      level: 0,
      floor: 'concrete',
      access: 'forbidden-to-some',
      rects: [{ x: 18, y: 1, w: 3, h: 2 }],
    },

    // --- Upstairs
    {
      id: 'parents-bedroom',
      name: "Parents' bedroom",
      level: 1,
      floor: 'carpet',
      access: 'private',
      owners: ['Viktor', 'Hana'],
      rects: [{ x: 3, y: 3, w: 5, h: 4 }],
    },
    { id: 'bathroom', name: 'Bathroom', level: 1, floor: 'tile', bathroom: true, rects: [{ x: 8, y: 3, w: 3, h: 4 }] },
    {
      id: 'ema-room',
      name: "Ema's room",
      level: 1,
      floor: 'carpet',
      access: 'private',
      owners: ['Ema'],
      rects: [{ x: 11, y: 3, w: 4, h: 4 }],
    },
    { id: 'landing', name: 'Landing', level: 1, floor: 'planks', rects: [{ x: 3, y: 7, w: 12, h: 2 }] },
    {
      id: 'tom-room',
      name: "Tom's room",
      level: 1,
      floor: 'carpet',
      access: 'private',
      owners: ['Tom'],
      rects: [{ x: 9, y: 9, w: 6, h: 4 }],
    },

    // --- Cellar
    { id: 'cellar', name: 'Cellar', level: -1, floor: 'concrete', rects: [{ x: 5, y: 7, w: 10, h: 6 }] },
  ],

  openings: [
    // Kitchen to dining room
    { level: 0, x: 8, y: 4, side: 'E' },
    { level: 0, x: 8, y: 5, side: 'E' },
    // Dining room to hall
    { level: 0, x: 9, y: 6, side: 'S' },
    // Hall to living room
    { level: 0, x: 9, y: 7, side: 'E' },
    { level: 0, x: 9, y: 8, side: 'E' },
  ],

  doors: [
    { id: 'front-door', name: 'Front door', level: 0, x: 8, y: 12, side: 'S', lock: 'house' },
    { id: 'back-door', name: 'Back door', level: 0, x: 6, y: 3, side: 'N', lock: 'house' },
    { id: 'garden-door', name: 'Garden door', level: 0, x: 14, y: 10, side: 'E', lock: 'house' },
    { id: 'kitchen-door', name: 'Kitchen door', level: 0, x: 6, y: 6, side: 'S' },
    { id: 'toilet-door', name: 'Toilet door', level: 0, x: 4, y: 7, side: 'E' },
    { id: 'study-door', name: 'Study door', level: 0, x: 5, y: 9, side: 'N' },
    // Viktor keeps the rocket shed locked: it is not for the children.
    { id: 'shed-door', name: 'Shed door', level: 0, x: 19, y: 2, side: 'S', state: 'locked', lock: 'shed' },
    { id: 'parents-door', name: "Parents' bedroom door", level: 1, x: 5, y: 6, side: 'S' },
    { id: 'bathroom-door', name: 'Bathroom door', level: 1, x: 9, y: 6, side: 'S' },
    { id: 'ema-door', name: "Ema's door", level: 1, x: 12, y: 6, side: 'S' },
    { id: 'tom-door', name: "Tom's door", level: 1, x: 11, y: 9, side: 'N' },
  ],

  stairs: [
    // Hall up to the landing: step on at (7, 12), arrive at (7, 8) upstairs.
    { id: 'stairs-up', lower: 0, x: 7, y: 12, dir: 'N', length: 3 },
    // Cellar up to the hall: step on at (9, 12) in the cellar, arrive at (9, 8).
    { id: 'stairs-cellar', lower: -1, x: 9, y: 12, dir: 'N', length: 3 },
  ],

  objects: [
    // --- Kitchen (x 3..8, y 3..6)
    { type: 'fridge', level: 0, x: 3, y: 3, facing: 'S' },
    { type: 'sink', level: 0, x: 4, y: 3, facing: 'S' },
    { type: 'counter', level: 0, x: 5, y: 3, facing: 'S' },
    { type: 'dishwasher', level: 0, x: 7, y: 3, facing: 'S' },
    { type: 'coffee_machine', level: 0, x: 8, y: 3, facing: 'S' },
    { type: 'stove', level: 0, x: 3, y: 5, facing: 'E' },
    { type: 'oven', level: 0, x: 3, y: 6, facing: 'E' },
    { type: 'microwave', level: 0, x: 5, y: 6, facing: 'N' },
    { type: 'bin', level: 0, x: 7, y: 6, facing: 'N' },

    // --- Dining room (x 9..14, y 3..6)
    { type: 'dining_table', level: 0, x: 10, y: 4, facing: 'S' },
    { type: 'chair', level: 0, x: 10, y: 3, facing: 'S' },
    { type: 'chair', level: 0, x: 11, y: 3, facing: 'S' },
    { type: 'chair', level: 0, x: 12, y: 3, facing: 'S' },
    { type: 'chair', level: 0, x: 10, y: 6, facing: 'N' },
    { type: 'chair', level: 0, x: 11, y: 6, facing: 'N' },
    { type: 'chair', level: 0, x: 12, y: 6, facing: 'N' },
    { type: 'sideboard', level: 0, x: 13, y: 3, facing: 'S' },
    { type: 'liquor_cabinet', level: 0, x: 14, y: 6, facing: 'N' },

    // --- Toilet downstairs (x 3..4, y 7..8)
    { type: 'toilet', level: 0, x: 3, y: 8, facing: 'N' },
    { type: 'sink', level: 0, x: 4, y: 8, facing: 'N' },

    // --- Study (x 3..6, y 9..12)
    { type: 'bookshelf', level: 0, x: 3, y: 9, facing: 'S' },
    { type: 'computer_desk', level: 0, x: 3, y: 12, facing: 'N' },

    // --- Hall: the nook by the front door
    { type: 'shoe_rack', level: 0, x: 9, y: 12, facing: 'W' },

    // --- Living room (x 10..14, y 7..12)
    { type: 'vase', level: 0, x: 11, y: 7, facing: 'S' },
    { type: 'bookshelf', level: 0, x: 12, y: 7, facing: 'S' },
    { type: 'stereo', level: 0, x: 14, y: 7, facing: 'S' },
    { type: 'sofa', level: 0, x: 11, y: 9, facing: 'S' },
    { type: 'armchair', level: 0, x: 14, y: 12, facing: 'N' },
    { type: 'tv', level: 0, x: 11, y: 12, facing: 'N' },
    { type: 'game_console', level: 0, x: 13, y: 12, facing: 'N' },

    // --- Garden
    { type: 'flower_bed', level: 0, x: 3, y: 13, facing: 'S' },
    { type: 'flower_bed', level: 0, x: 5, y: 13, facing: 'S' },
    { type: 'bench', level: 0, x: 11, y: 13, facing: 'S' },
    { type: 'flower_bed', level: 0, x: 13, y: 13, facing: 'S' },
    { type: 'grill', level: 0, x: 16, y: 12, facing: 'N' },
    { type: 'trampoline', level: 0, x: 18, y: 8, facing: 'W' },
    { type: 'rocket', level: 0, x: 20, y: 1, facing: 'W' },

    // --- Parents' bedroom (x 3..7, y 3..6)
    { type: 'double_bed', level: 1, x: 4, y: 3, facing: 'S' },
    { type: 'wardrobe', level: 1, x: 6, y: 3, facing: 'S' },
    { type: 'dresser', level: 1, x: 3, y: 6, facing: 'N' },

    // --- Bathroom (x 8..10, y 3..6)
    { type: 'bathtub', level: 1, x: 8, y: 3, facing: 'S' },
    { type: 'shower', level: 1, x: 10, y: 3, facing: 'S' },
    { type: 'sink', level: 1, x: 10, y: 5, facing: 'W' },
    { type: 'mirror', level: 1, x: 10, y: 6, facing: 'W' },
    { type: 'toilet', level: 1, x: 8, y: 6, facing: 'N' },

    // --- Ema's room (x 11..14, y 3..6)
    { type: 'computer_desk', level: 1, x: 11, y: 3, facing: 'S' },
    { type: 'poster', level: 1, x: 13, y: 3, facing: 'S' },
    { type: 'bed', level: 1, x: 14, y: 3, facing: 'S' },
    { type: 'guitar', level: 1, x: 14, y: 6, facing: 'W' },

    // --- Tom's room (x 9..14, y 9..12)
    { type: 'poster', level: 1, x: 9, y: 10, facing: 'E' },
    { type: 'toys', level: 1, x: 12, y: 11, facing: 'S' },
    { type: 'computer_desk', level: 1, x: 9, y: 12, facing: 'N' },
    { type: 'bed', level: 1, x: 14, y: 11, facing: 'N' },

    // --- Cellar (x 5..14, y 7..12)
    { type: 'washing_machine', level: -1, x: 5, y: 7, facing: 'S' },
    { type: 'boiler', level: -1, x: 6, y: 7, facing: 'S' },
    { type: 'storage_shelves', level: -1, x: 11, y: 7, facing: 'S' },
    { type: 'storage_shelves', level: -1, x: 13, y: 7, facing: 'S' },
    { type: 'workbench', level: -1, x: 5, y: 12, facing: 'N' },
    { type: 'weights', level: -1, x: 12, y: 12, facing: 'N' },
  ],

  // Beside the parents' bed.
  spawn: { level: 1, x: 4, y: 5 },
};
