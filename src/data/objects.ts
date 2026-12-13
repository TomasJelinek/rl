import type { ObjectTypeDef } from '../sim/world/types.ts';

/**
 * Every object of the house (docs/design.md section 3).
 * Sizes are the footprint in tiles when the object faces north or south.
 * Adverts and concepts are added in later steps.
 */
export const OBJECT_TYPES: readonly ObjectTypeDef[] = [
  // Kitchen
  { id: 'fridge', name: 'Fridge', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, stock: 32 },
  { id: 'stove', name: 'Stove', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'oven', name: 'Oven', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'microwave', name: 'Microwave', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'sink', name: 'Sink', w: 1, h: 1, walk: 'block', use: 'front', breakable: true },
  { id: 'dishwasher', name: 'Dishwasher', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'coffee_machine', name: 'Coffee machine', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'counter', name: 'Counter', w: 1, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'bin', name: 'Bin', w: 1, h: 1, walk: 'block', use: 'front' },
  // Dining room
  { id: 'dining_table', name: 'Dining table', w: 3, h: 2, walk: 'block', use: 'around' },
  { id: 'chair', name: 'Chair', w: 1, h: 1, walk: 'free', use: 'on' },
  { id: 'sideboard', name: 'Sideboard', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'liquor_cabinet', name: 'Liquor cabinet', w: 1, h: 1, walk: 'block', use: 'front', holds: true, lock: 'liquor', adultsOnly: true },
  // Living room
  { id: 'sofa', name: 'Sofa', w: 3, h: 1, walk: 'block', use: 'front', capacity: 3 },
  { id: 'armchair', name: 'Armchair', w: 1, h: 1, walk: 'block', use: 'front' },
  { id: 'tv', name: 'TV', w: 2, h: 1, walk: 'block', use: 'front', breakable: true, capacity: 4, electric: true },
  { id: 'game_console', name: 'Game console', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, capacity: 2, small: true, electric: true },
  { id: 'bookshelf', name: 'Bookshelf', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'stereo', name: 'Stereo', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  // Hana's grandmother's vase, on its own little stand. One knock and it is in pieces.
  { id: 'vase', name: 'Vase', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, fragile: true },
  // Bathroom and toilet
  { id: 'toilet', name: 'Toilet', w: 1, h: 1, walk: 'block', use: 'front', breakable: true },
  { id: 'shower', name: 'Shower', w: 1, h: 1, walk: 'block', use: 'front', breakable: true },
  { id: 'bathtub', name: 'Bathtub', w: 2, h: 1, walk: 'block', use: 'front' },
  { id: 'mirror', name: 'Mirror', w: 1, h: 1, walk: 'block', use: 'front' },
  // Bedrooms and study
  { id: 'double_bed', name: 'Double bed', w: 2, h: 2, walk: 'block', use: 'front', capacity: 2, holds: true },
  { id: 'bed', name: 'Bed', w: 1, h: 2, walk: 'block', use: 'front', holds: true },
  { id: 'wardrobe', name: 'Wardrobe', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'dresser', name: 'Dresser', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'computer_desk', name: 'Desk with computer', w: 2, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'guitar', name: 'Guitar', w: 1, h: 1, walk: 'block', use: 'front', small: true },
  { id: 'shoe_rack', name: 'Shoe rack', w: 1, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'toys', name: 'Toys', w: 1, h: 1, walk: 'free', use: 'on', small: true },
  { id: 'poster', name: 'Poster', w: 1, h: 1, walk: 'free', use: 'on', wallMounted: true },
  // Cellar
  { id: 'washing_machine', name: 'Washing machine', w: 1, h: 1, walk: 'block', use: 'front', breakable: true, electric: true },
  { id: 'workbench', name: 'Workbench', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'storage_shelves', name: 'Storage shelves', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'weights', name: 'Weights', w: 2, h: 1, walk: 'block', use: 'front' },
  { id: 'boiler', name: 'Boiler', w: 1, h: 1, walk: 'block', use: 'front', breakable: true },
  // Garden
  { id: 'bench', name: 'Garden bench', w: 2, h: 1, walk: 'block', use: 'front', capacity: 2 },
  { id: 'grill', name: 'Grill', w: 1, h: 1, walk: 'block', use: 'front' },
  { id: 'flower_bed', name: 'Flower bed', w: 2, h: 1, walk: 'block', use: 'front', holds: true },
  { id: 'trampoline', name: 'Trampoline', w: 2, h: 2, walk: 'block', use: 'front', breakable: true },
  { id: 'rocket', name: "Viktor's rocket", w: 1, h: 1, walk: 'block', use: 'front' },
];
