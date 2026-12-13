import type { ActionDef } from '../sim/agent/actions.ts';

/**
 * What each object offers (docs/design.md section 3: every object advertises).
 * `effects` are totals over the whole action. Tuning lives here, not in code.
 */
const SEATS = ['sofa', 'armchair'];
const GOOD_MEAL = { id: 'meal', label: 'enjoyed a good meal', value: 8, hours: 4 };
const DISHES = [{ type: 'sink', amount: 22 }];

export const ADVERTS: Readonly<Record<string, readonly ActionDef[]>> = {
  // --- Kitchen -------------------------------------------------------------
  fridge: [
    { id: 'snack', label: 'Have a snack', doing: 'having a snack', icon: '🍴', minutes: 4, effects: { hunger: 24, bowel: -5 }, food: 'snack', group: 'meal', takes: { from: 'fridge', amount: 1 } },
    // Only for those who believe there is some left (section 7): the rest of a cake someone baked.
    { id: 'cake', label: 'Have a slice of cake', doing: 'eating a slice of cake', icon: '🍰', minutes: 5, effects: { hunger: 22, fun: 10, bowel: -4 }, food: 'cake', group: 'meal', item: 'cake', moodlet: { id: 'cake', label: 'had home-made cake', value: 7, hours: 3 } },
    { id: 'juice', label: 'Drink some juice', doing: 'drinking juice', icon: '🥤', minutes: 3, effects: { thirst: 45, bladder: -12 }, alone: { doing: 'drinking straight from the carton', icon: '🧃' } },
  ],
  stove: [
    {
      id: 'cook',
      takes: { from: 'fridge', amount: 2 },
      stages: ['adult', 'teen'],
      hobby: 'cooking', mishap: 'burn',
      label: 'Cook a meal',
      doing: 'cooking a meal',
      icon: '🍳',
      minutes: 25,
      effects: { hunger: -2, fun: 2 },
      dirt: 18,
      then: { type: 'chair', action: 'eat-meal' },
    },
    {
      // The family's dinner (section 10): cooked by one, eaten by all when it is called.
      id: 'cook-dinner',
      takes: { from: 'fridge', amount: 4 },
      hobby: 'cooking', mishap: 'burn',
      label: 'Cook dinner for everyone',
      doing: 'cooking for everyone',
      icon: '🍲',
      minutes: 35,
      effects: { hunger: -2, fun: 2 },
      dirt: 25,
      autonomous: false,
    },
  ],
  oven: [
    {
      id: 'bake',
      takes: { from: 'fridge', amount: 2 },
      stages: ['adult', 'teen'],
      hobby: 'cooking', mishap: 'burn',
      label: 'Bake a cake',
      doing: 'baking a cake',
      icon: '🍰',
      hours: [13, 19],
      minutes: 40,
      effects: { fun: 6 },
      dirt: 12,
      then: { type: 'chair', action: 'eat-cake' },
      leaves: { type: 'fridge', item: 'cake', amount: 3 },
    },
  ],
  microwave: [
    {
      id: 'leftovers',
      label: 'Heat up leftovers',
      doing: 'heating up leftovers',
      icon: '🍴',
      minutes: 5,
      effects: {},
      dirt: 10,
      then: { type: 'chair', action: 'eat-leftovers' },
    },
  ],
  sink: [
    { id: 'water', label: 'Drink water', doing: 'drinking water', icon: '🥤', minutes: 2, effects: { thirst: 35, bladder: -10 } },
    { id: 'hands', label: 'Wash hands', doing: 'washing hands', icon: '🧼', minutes: 2, effects: { hygiene: 12 }, dirt: 3, when: { hygiene: 75 } },
  ],
  dishwasher: [
    {
      id: 'run',
      label: 'Run the dishwasher',
      doing: 'loading the dishwasher',
      icon: '🧽',
      minutes: 6,
      effects: { fun: -1 },
      cleans: ['sink', 'stove', 'counter', 'microwave', 'oven'],
    },
  ],
  coffee_machine: [
    {
      id: 'coffee',
      stages: ['adult', 'teen'],
      label: 'Make coffee',
      doing: 'making coffee',
      icon: '☕',
      minutes: 4,
      effects: { energy: 12, thirst: 15, bladder: -12 },
      moodlet: { id: 'coffee', label: 'had a fresh coffee', value: 4, hours: 2 },
    },
  ],
  counter: [
    {
      id: 'sandwich',
      takes: { from: 'fridge', amount: 1 },
      food: 'sandwich', group: 'meal', alone: { doing: 'dancing in the kitchen with a sandwich', icon: '💃' },
      label: 'Make a sandwich',
      doing: 'eating a sandwich',
      icon: '🥪',
      minutes: 9,
      effects: { hunger: 42, bowel: -8 },
      dirt: 15,
    },
  ],
  bin: [
    {
      id: 'rummage',
      food: 'bin',
      label: 'Eat from the bin',
      doing: 'eating from the bin',
      icon: '🗑️',
      minutes: 4,
      effects: { hunger: 12, hygiene: -25 },
      autonomous: false,
      moodlet: { id: 'bin', label: 'ate from the bin', value: -12, hours: 5 },
    },
  ],

  // --- Dining room ---------------------------------------------------------
  chair: [
    { id: 'sit', label: 'Sit down', doing: 'sitting at the table', icon: '🪑', minutes: 12, effects: { energy: 2 }, pose: 'sit', on: true, autonomous: false },
    {
      id: 'eat-meal',
      food: 'meal', group: 'meal', mishap: 'drop',
      label: 'Eat the meal',
      doing: 'eating a cooked meal',
      icon: '🍴',
      minutes: 20,
      effects: { hunger: 80, thirst: 10, bowel: -15 },
      pose: 'sit',
      on: true,
      hidden: true,
      dirties: DISHES,
      moodlet: GOOD_MEAL,
    },
    {
      id: 'eat-cake',
      food: 'cake', group: 'meal', mishap: 'drop',
      label: 'Eat the cake',
      doing: 'eating cake',
      icon: '🍰',
      minutes: 12,
      effects: { hunger: 45, fun: 14, bowel: -8 },
      pose: 'sit',
      on: true,
      hidden: true,
      dirties: DISHES,
      moodlet: { id: 'cake', label: 'had home-made cake', value: 7, hours: 3 },
    },
    {
      id: 'eat-leftovers',
      food: 'leftovers', group: 'meal',
      label: 'Eat the leftovers',
      doing: 'eating leftovers',
      icon: '🍴',
      minutes: 12,
      effects: { hunger: 52, bowel: -10 },
      pose: 'sit',
      on: true,
      hidden: true,
      dirties: [{ type: 'sink', amount: 12 }],
    },
  ],
  liquor_cabinet: [
    {
      id: 'drink',
      stages: ['adult'], alcohol: true,
      label: 'Have a drink',
      doing: 'having a drink',
      icon: '🥃',
      minutes: 10,
      effects: { fun: 34, thirst: 8, bladder: -12, energy: -4 },
      hours: [18, 24],
      moodlet: { id: 'tipsy', label: 'feels pleasantly tipsy', value: 6, hours: 3 },
    },
  ],

  // --- Living room ---------------------------------------------------------
  sofa: [
    { id: 'sit', label: 'Sit on the sofa', doing: 'sitting on the sofa', icon: '🛋️', minutes: 20, effects: { energy: 4, fun: 3 }, pose: 'sit', on: true, autonomous: false },
    {
      id: 'nap',
      group: 'sleep',
      label: 'Take a nap',
      doing: 'napping on the sofa',
      icon: '💤',
      minutes: 60,
      effects: { energy: 20 },
      pose: 'lie',
      on: true,
      sleep: true,
      hours: [11, 19],
      when: { energy: 40 },
    },
    // Where someone ends up after a quarrel, or when their bed is taken.
    {
      id: 'sleep',
      label: 'Sleep on the sofa',
      doing: 'asleep on the sofa',
      icon: '💤',
      minutes: 600,
      effects: { energy: 100 },
      until: 'energy',
      pose: 'lie',
      on: true,
      sleep: true,
      group: 'sleep',
      moodlet: { id: 'stiff', label: 'has a stiff neck from the sofa', value: -4, hours: 4 },
    },
  ],
  armchair: [
    { id: 'sit', label: 'Sit in the armchair', doing: 'sitting in the armchair', icon: '🪑', minutes: 20, effects: { energy: 4, fun: 3 }, pose: 'sit', on: true, autonomous: false },
  ],
  tv: [
    { id: 'watch', label: 'Watch TV', doing: 'watching TV', icon: '📺', minutes: 60, effects: { fun: 40, energy: 2 }, seat: SEATS, hobby: 'tv', group: 'screen' },
  ],
  game_console: [
    { id: 'play', label: 'Play video games', doing: 'playing video games', icon: '🎮', minutes: 60, effects: { fun: 55, energy: -4 }, seat: SEATS, hobby: 'games', group: 'screen' },
  ],
  bookshelf: [
    { id: 'read', label: 'Read a book', doing: 'reading a book', icon: '📖', minutes: 45, effects: { fun: 40 }, seat: SEATS, hobby: 'reading', group: 'hobby' },
  ],
  vase: [{ id: 'admire', label: 'Admire the vase', doing: 'admiring the vase', icon: '🏺', minutes: 4, effects: { fun: 3 }, pose: 'stand', autonomous: false }],
  stereo: [
    { id: 'listen', label: 'Listen to music', doing: 'listening to music', icon: '🎵', minutes: 30, effects: { fun: 36 }, seat: SEATS, hobby: 'music' },
    { id: 'dance', label: 'Dance', doing: 'dancing', icon: '💃', minutes: 15, effects: { fun: 40, energy: -6, hygiene: -4 }, pose: 'stand', hobby: 'dancing', active: true },
  ],

  // --- Bathroom ------------------------------------------------------------
  toilet: [
    { id: 'pee', label: 'Pee', doing: 'peeing', icon: '🚽', minutes: 3, effects: { bladder: 100, hygiene: -4 }, pose: 'stand', dirt: 4, when: { bladder: 45 } },
    {
      id: 'poo',
      label: 'Poo',
      doing: 'sitting on the toilet',
      icon: '🚽',
      minutes: 10,
      effects: { bowel: 100, bladder: 35, hygiene: -8 },
      pose: 'sit',
      on: true,
      dirt: 7,
      when: { bowel: 40 },
    },
  ],
  shower: [
    {
      id: 'shower',
      alone: { doing: 'singing in the shower', icon: '🎤' },
      label: 'Take a shower',
      doing: 'taking a shower',
      icon: '🚿',
      minutes: 12,
      effects: { hygiene: 80 },
      when: { hygiene: 55 },
      pose: 'stand',
      on: true,
      dirt: 12,
      moodlet: { id: 'fresh', label: 'feels fresh', value: 5, hours: 3 },
    },
  ],
  bathtub: [
    {
      id: 'bath',
      mishap: 'flood', alone: { doing: 'singing in the bath', icon: '🎤' },
      label: 'Take a bath',
      doing: 'taking a bath',
      icon: '🛁',
      minutes: 40,
      effects: { hygiene: 90, fun: 10, energy: 4 },
      when: { hygiene: 50 },
      pose: 'lie',
      on: true,
      dirt: 14,
      moodlet: { id: 'fresh', label: 'feels fresh', value: 5, hours: 3 },
    },
  ],
  mirror: [
    // Lonely people talk to objects (section 4.3). Until the family moves in, this is company.
    { id: 'talk', label: 'Talk to the mirror', doing: 'talking to the mirror', icon: '💬', minutes: 8, effects: { social: 22 }, pose: 'stand', alone: { doing: 'pulling faces at the mirror', icon: '🤪' } },
  ],

  // --- Bedrooms and study --------------------------------------------------
  double_bed: [
    { id: 'sleep', label: 'Sleep', doing: 'asleep in bed', icon: '💤', minutes: 600, effects: { energy: 118 }, until: 'energy', pose: 'lie', on: true, sleep: true, group: 'sleep' },
    { id: 'nap', label: 'Take a nap', doing: 'napping', icon: '💤', minutes: 45, effects: { energy: 16 }, pose: 'lie', on: true, sleep: true, hours: [11, 19], when: { energy: 40 }, group: 'sleep' },
  ],
  bed: [
    { id: 'sleep', label: 'Sleep', doing: 'asleep in bed', icon: '💤', minutes: 600, effects: { energy: 118 }, until: 'energy', pose: 'lie', on: true, sleep: true, group: 'sleep' },
    { id: 'nap', label: 'Take a nap', doing: 'napping', icon: '💤', minutes: 45, effects: { energy: 16 }, pose: 'lie', on: true, sleep: true, hours: [11, 19], when: { energy: 40 }, group: 'sleep' },
  ],
  wardrobe: [
    { id: 'change', label: 'Change clothes', doing: 'changing clothes', icon: '👕', minutes: 5, effects: { hygiene: 8 }, when: { hygiene: 70 } },
  ],
  computer_desk: [
    { id: 'play', label: 'Play on the computer', doing: 'playing on the computer', icon: '🖥️', minutes: 60, effects: { fun: 45, energy: -3 }, hobby: 'games', group: 'screen', alone: { doing: 'playing on the computer and picking their nose', icon: '👃' } },
    { id: 'homework', label: 'Do homework', doing: 'doing homework', icon: '📚', minutes: 45, effects: { fun: -6, energy: -3 }, duty: 'homework' },
    { id: 'chat', label: 'Chat online', doing: 'chatting online', icon: '💬', minutes: 30, effects: { social: 28, fun: 6 }, stages: ['adult', 'teen'] },
  ],
  guitar: [
    { id: 'play', label: 'Play the guitar', doing: 'playing the guitar', icon: '🎸', minutes: 40, effects: { fun: 45 }, hobby: 'guitar', group: 'hobby', hours: [8, 23] },
  ],
  shoe_rack: [
    {
      id: 'jog',
      label: 'Go for a run',
      doing: 'out for a run round the garden',
      icon: '🏃',
      minutes: 30,
      effects: { fun: 40, energy: -14, hygiene: -14, thirst: -10 },
      hobby: 'jogging',
      active: true,
      roam: 'garden',
      pose: 'stand',
      hours: [6, 21],
    },
  ],
  storage_shelves: [
    {
      id: 'hunt',
      label: 'Hunt for ghosts',
      doing: 'hunting ghosts in the cellar',
      icon: '👻',
      minutes: 40,
      effects: { fun: 46, energy: -6 },
      hobby: 'ghosts',
      roam: 'cellar',
      pose: 'stand',
      stages: ['child'],
      hours: [9, 19],
    },
  ],
  toys: [
    { id: 'play', label: 'Play with the toys', doing: 'playing with toys', icon: '🧸', minutes: 40, effects: { fun: 45 }, pose: 'sit', hobby: 'toys', stages: ['child'] },
  ],
  poster: [
    { id: 'admire', label: 'Look at the poster', doing: 'looking at a poster', icon: '🖼️', minutes: 3, effects: { fun: 3 }, autonomous: false, pose: 'stand' },
  ],

  // --- Cellar --------------------------------------------------------------
  washing_machine: [
    { id: 'laundry', label: 'Do the laundry', doing: 'doing the laundry', icon: '🧺', minutes: 10, effects: { fun: -2 }, autonomous: false },
  ],
  workbench: [
    { id: 'tinker', label: 'Tinker', doing: 'tinkering at the workbench', icon: '🛠️', minutes: 60, effects: { fun: 44, hygiene: -6 }, dirt: 6, hobby: 'tinkering', group: 'hobby' },
  ],
  weights: [
    { id: 'lift', label: 'Lift weights', doing: 'lifting weights', icon: '🏋️', minutes: 30, effects: { fun: 38, energy: -10, hygiene: -10, thirst: -8 }, hobby: 'weights', active: true },
  ],

  // --- Garden --------------------------------------------------------------
  bench: [
    { id: 'sit', label: 'Sit on the bench', doing: 'sitting on the garden bench', icon: '🌳', minutes: 20, effects: { fun: 30, energy: 3 }, pose: 'sit', on: true, hours: [7, 21] },
  ],
  grill: [
    {
      id: 'grill',
      takes: { from: 'fridge', amount: 1 },
      stages: ['adult', 'teen'],
      hobby: 'cooking', food: 'sausage', mishap: 'burn', group: 'meal',
      label: 'Grill sausages',
      doing: 'grilling sausages',
      icon: '🌭',
      minutes: 35,
      effects: { hunger: 68, fun: 12, hygiene: -5, bowel: -12 },
      dirt: 20,
      hours: [11, 20],
      moodlet: GOOD_MEAL,
    },
  ],
  flower_bed: [
    { id: 'water', label: 'Water the flowers', doing: 'watering the flowers', icon: '🌼', minutes: 10, effects: { fun: 30 }, hours: [7, 20], hobby: 'gardening' },
  ],
  trampoline: [
    { id: 'jump', label: 'Jump on the trampoline', doing: 'jumping on the trampoline', icon: '🤸', minutes: 25, effects: { fun: 44, energy: -10, hygiene: -6 }, pose: 'stand', on: true, hours: [8, 21], hobby: 'trampoline', active: true },
  ],
  rocket: [
    { id: 'build', label: 'Work on the rocket', doing: 'working on the rocket', icon: '🚀', minutes: 90, effects: { fun: 50, energy: -8, hygiene: -8 }, hours: [8, 22], hobby: 'rocketry', group: 'hobby', stages: ['adult'] },
  ],
};
