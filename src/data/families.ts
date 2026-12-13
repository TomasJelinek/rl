import type { PersonDef } from '../sim/agent/character.ts';

/**
 * The starter family (docs/design.md section 11): four people who could not be
 * mistaken for one another, in looks, in what they enjoy and in how they crack.
 */
export const NOVAKS: readonly PersonDef[] = [
  {
    name: 'Viktor',
    surname: 'Novak',
    sex: 'm',
    age: 42,
    job: 'Car mechanic',
    bedType: 'double_bed',
    stage: 'adult',
    color: 0x3f6f9f,
    // Oily blue overalls, broad shoulders, a heavy tread.
    look: { shirt: 0x3f6f9f, trousers: 0x35557a, skin: 0xe2b48c, hair: 0x4a3324, height: 1, build: 1.18, hairStyle: 'short', item: 'overalls', gait: 'heavy' },
    attributes: { strength: 8, agility: 4, endurance: 6, intelligence: 6, charisma: 4, willpower: 6, creativity: 6, perception: 5 },
    personality: { extraversion: 30, neatness: 50, activity: 45, playfulness: 40, kindness: 55, calm: 60, curiosity: 60 },
    quirks: ['snorer'],
    hobbies: { tinkering: 90, rocketry: 95, tv: 70, weights: 55, cooking: 45, music: 40, reading: 30 },
    likes: ['sausage', 'meal'],
    hates: ['leftovers'],
    skills: { cooking: 3, handiness: 7 },
    family: { Hana: 'spouse', Ema: 'child', Tom: 'child' },
    fears: [{ id: 'dancing', label: 'dancing in front of people', action: 'dance', watched: true }],
    wishes: [
      { hobby: 'tinkering', label: 'get the old radio working', hours: 4 },
      { hobby: 'rocketry', label: 'launch a rocket that works', hours: 30, lasting: true },
    ],
    // A man of few words, most of them about engines.
    speech: { register: 'rough', pet: ['proper', 'Right'], catchphrase: 'It only needs a new gasket', catchWhen: ['repair', 'tinkering', 'rocketry'], pitch: 150 },
    // Dad jokes, and he will not hear a word against the rocket.
    humour: { style: 'dad', sore: ['catchphrase'] },
    // Monday, 06:00: just out of bed.
    needs: { hunger: 45, thirst: 50, bladder: 30, bowel: 55, energy: 94, hygiene: 55, fun: 60, social: 62 },
  },
  {
    name: 'Hana',
    surname: 'Novak',
    sex: 'f',
    age: 40,
    job: 'Nurse',
    bedType: 'double_bed',
    stage: 'adult',
    color: 0xd9577a,
    // Always in running shoes, quick on her feet.
    look: { shirt: 0xd9577a, trousers: 0x3b3f52, skin: 0xedc4a0, hair: 0x6b3a22, height: 0.95, build: 0.92, hairStyle: 'bob', item: 'running-shoes', gait: 'brisk' },
    attributes: { strength: 5, agility: 7, endurance: 8, intelligence: 7, charisma: 8, willpower: 8, creativity: 5, perception: 8 },
    personality: { extraversion: 65, neatness: 85, activity: 75, playfulness: 45, kindness: 80, calm: 55, curiosity: 50 },
    quirks: [],
    hobbies: { jogging: 90, cooking: 85, reading: 80, gardening: 65, music: 45, tv: 35 },
    likes: ['meal', 'cake'],
    hates: ['bin'],
    skills: { cooking: 7, handiness: 3 },
    // Warm, quick, and always one step ahead of the mess.
    speech: { pet: ['lovely', 'sweetie'], catchphrase: 'Chop chop', catchWhen: ['hurry'], pitch: 262 },
    // Dry, and proud of her cooking.
    humour: { style: 'dry', sore: ['burnt'] },
    family: { Viktor: 'spouse', Ema: 'child', Tom: 'child' },
    fears: [{ id: 'filthy-kitchen', label: 'a filthy kitchen', room: 'kitchen', filthy: true }],
    wishes: [
      { hobby: 'jogging', label: 'run a personal best', hours: 2 },
      { hobby: 'reading', label: 'finish the novel', hours: 3 },
      { hobby: 'cooking', label: 'cook something special', hours: 2 },
      { hobby: 'gardening', label: 'get the roses to bloom', hours: 1 },
    ],
    needs: { hunger: 50, thirst: 45, bladder: 42, bowel: 70, energy: 96, hygiene: 60, fun: 62, social: 55 },
  },
  {
    name: 'Ema',
    surname: 'Novak',
    sex: 'f',
    age: 15,
    job: 'Schoolgirl',
    bedType: 'bed',
    stage: 'teen',
    color: 0x8a5bc7,
    // Headphones round her neck, a slouch, and no hurry.
    look: { shirt: 0x8a5bc7, trousers: 0x2c2c34, skin: 0xedc4a0, hair: 0x2a1c14, height: 0.9, build: 0.86, hairStyle: 'long', item: 'headphones', gait: 'slouch' },
    attributes: { strength: 4, agility: 6, endurance: 4, intelligence: 8, charisma: 6, willpower: 3, creativity: 8, perception: 6 },
    personality: { extraversion: 45, neatness: 25, activity: 30, playfulness: 70, kindness: 40, calm: 30, curiosity: 65 },
    quirks: ['night-owl', 'abrasive'],
    hobbies: { games: 92, guitar: 88, music: 75, tv: 55, dancing: 40 },
    likes: ['snack', 'cake'],
    hates: ['meal'],
    skills: { cooking: 2, handiness: 2 },
    family: { Viktor: 'parent', Hana: 'parent', Tom: 'sibling' },
    speech: { pet: ['literally', 'whatever'], catchphrase: 'I am not even joking', catchWhen: ['insist'], pitch: 330 },
    // Teases, and cannot stand being called lazy.
    humour: { style: 'teasing', sore: ['lazy'] },
    fears: [{ id: 'report', label: 'her school report being read', event: true }],
    wishes: [
      { hobby: 'games', label: 'beat the final boss', hours: 5 },
      { hobby: 'guitar', label: 'learn the new song', hours: 3 },
    ],
    needs: { hunger: 55, thirst: 55, bladder: 50, bowel: 75, energy: 70, hygiene: 62, fun: 50, social: 60 },
  },
  {
    name: 'Tom',
    surname: 'Novak',
    sex: 'm',
    age: 8,
    job: 'Schoolboy',
    bedType: 'bed',
    stage: 'child',
    color: 0xe0a02c,
    // A cape made from a towel, and a walk that is mostly bouncing.
    look: { shirt: 0xe0a02c, trousers: 0x4f7a3a, skin: 0xe8bb95, hair: 0xb8863a, height: 0.68, build: 0.8, hairStyle: 'spiky', item: 'cape', gait: 'bouncy' },
    attributes: { strength: 3, agility: 8, endurance: 7, intelligence: 5, charisma: 6, willpower: 4, creativity: 7, perception: 3 },
    personality: { extraversion: 75, neatness: 15, activity: 95, playfulness: 90, kindness: 55, calm: 45, curiosity: 90 },
    quirks: ['prankster', 'daredevil'],
    hobbies: { trampoline: 95, ghosts: 90, toys: 85, games: 65, tv: 45, dancing: 50 },
    likes: ['cake', 'snack', 'sausage'],
    hates: ['leftovers'],
    skills: { cooking: 0, handiness: 1 },
    family: { Viktor: 'parent', Hana: 'parent', Ema: 'sibling' },
    speech: { pet: ['awesome', 'super'], catchphrase: 'Ghost hunters never give up', catchWhen: ['ghosts'], pitch: 466 },
    // Silly, and a prankster; anything that went wrong is "not his fault".
    humour: { style: 'pranks', sore: ['flooded'] },
    // He hunts ghosts down there by day, and will not set foot in it after dark.
    fears: [{ id: 'cellar-night', label: 'the cellar at night', room: 'cellar', night: true }],
    wishes: [
      { hobby: 'trampoline', label: 'land a somersault', hours: 2 },
      { hobby: 'ghosts', label: 'catch the cellar ghost', hours: 3 },
      { hobby: 'toys', label: 'build the tallest tower', hours: 2 },
    ],
    needs: { hunger: 48, thirst: 52, bladder: 38, bowel: 68, energy: 97, hygiene: 50, fun: 45, social: 58 },
  },
];
