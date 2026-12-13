import { describe, expect, it } from 'vitest';
import { ELBOW_ROOM, QUEUE_GAP, queueLine, queueOffset, slotOffset, stepAside } from '../src/render/crowd.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR } from '../src/sim/core/calendar.ts';
import { NOTABLE, type SimEvent } from '../src/sim/sim.ts';
import { CHRONICLE_ICONS, chronicleDays, splitAtNames } from '../src/ui/chronicle.ts';
import { moodWord, summary } from '../src/ui/inspector.ts';
import { blips, pitchOf } from '../src/ui/voice.ts';
import {
  STRESS_STEPS,
  TONE_ICONS,
  attributeRows,
  beliefLines,
  caseLines,
  conditions,
  faceOf,
  hobbyLine,
  humourLines,
  listed,
  peopleRows,
  personalityRows,
  quirkLine,
  secretLines,
  shameWord,
  speechBubble,
  stressWord,
  storyLine,
  talkLines,
  tasteLines,
  whoLine,
} from '../src/ui/words.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { commit, learnCulprit, noticeBroken } from '../src/sim/mind/secrets.ts';
import { SEEN } from '../src/sim/mind/beliefs.ts';
import { wronged } from '../src/sim/mind/mind.ts';
import { person, thing } from '../src/sim/mind/thought.ts';
import { speak } from '../src/sim/talk/speech.ts';
import { familySim, livingSim } from './helpers.ts';

describe('the Inspector in words', () => {
  it('has a word for every mood', () => {
    expect(moodWord(100)).toBe('delighted');
    expect(moodWord(30)).toBe('cheerful');
    expect(moodWord(0)).toBe('all right');
    expect(moodWord(-30)).toBe('grumpy');
    expect(moodWord(-100)).toBe('miserable');
  });

  it('sums someone up in one sentence, naming the lowest need', () => {
    const c = livingSim(1).characters[0]!;
    c.needs = fullNeeds();
    c.mood = 70;
    expect(summary(c)).toBe('Viktor is delighted.');
    c.needs.hunger = 30;
    c.needs.fun = 35;
    expect(summary(c)).toBe('Viktor is delighted, but hungry.');
    c.needs.energy = 5;
    c.mood = -50;
    expect(summary(c)).toBe('Viktor is miserable, and very tired.');
  });
});

describe('how someone is, in words and faces', () => {
  it('has a word for every step of the Stress table', () => {
    expect(stressWord(0)).toBe('calm');
    expect(stressWord(24.9)).toBe('calm');
    expect(stressWord(25)).toBe('on edge');
    expect(stressWord(50)).toBe('fed up');
    expect(stressWord(75)).toBe('at breaking point');
    expect(stressWord(100)).toBe('melting down');
    expect(STRESS_STEPS).toEqual([25, 50, 75]);
  });

  it('has a word for Shame', () => {
    expect(shameWord(0)).toBe('at ease');
    expect(shameWord(20)).toBe('sheepish');
    expect(shameWord(50)).toBe('embarrassed');
    expect(shameWord(90)).toBe('mortified');
  });

  it('shows the face of what matters most', () => {
    const c = familySim(1, false).characters[1]!;
    c.mood = 70;
    expect(faceOf(c)).toBe('😄');
    c.mood = -80;
    expect(faceOf(c)).toBe('😣');
    c.stress = 80;
    expect(faceOf(c)).toBe('😠');
    c.shame = 70;
    expect(faceOf(c)).toBe('😳');
    c.sick = { kind: 'cold', until: 1000, nextBout: 1000 };
    expect(faceOf(c)).toBe('🤒');
    c.meltdown = { until: 1000, style: 'cry', acts: 0 };
    expect(faceOf(c)).toBe('😭');
    c.pose.asleep = true;
    expect(faceOf(c)).toBe('😴');
  });

  it('lists a meltdown, an illness and an energy extreme only when they apply', () => {
    const c = familySim(1, false).characters[0]!;
    c.needs.energy = 60;
    expect(conditions(c)).toEqual([]);
    c.sick = { kind: 'cold', until: 1000, nextBout: 1000 };
    c.meltdown = { until: 1000, style: 'rage', acts: 0 };
    c.needs.energy = 5;
    expect(conditions(c)).toEqual(['🤬 In a rage: will not take orders', '🤒 Has a cold', '😵 Exhausted: barely upright']);
  });

  it('says who someone is in a line', () => {
    const [viktor, hana] = familySim(1, false).characters;
    expect(whoLine(viktor!)).toBe('Loves rocketry, tinkering and TV · snorer');
    expect(whoLine(hana!, 2)).toBe('Loves jogging and cooking');
    expect(listed(['a'])).toBe('a');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('the Chronicle panel', () => {
  const event = (tick: number, kind: SimEvent['kind'], text: string, character = 0): SimEvent => ({ tick, kind, character, text });

  it('lists the newest first, in groups of one day', () => {
    const events = [
      event(0, 'hug', 'Tom gave Hana a hug.', 3),
      event(TICKS_PER_GAME_HOUR, 'row', 'Ema and Tom had a row.', 2),
      // Monday starts at 06:00, so 20 hours on it is Tuesday, 02:00.
      event(20 * TICKS_PER_GAME_HOUR, 'meltdown', 'Viktor has had enough and is in a rage.'),
    ];
    const days = chronicleDays(events);
    expect(days.map((d) => [d.weekday, d.day])).toEqual([
      ['Tuesday', 2],
      ['Monday', 1],
    ]);
    expect(days[0]!.lines).toEqual([{ clock: '02:00', icon: '💥', text: 'Viktor has had enough and is in a rage.', character: 0 }]);
    expect(days[1]!.lines.map((l) => `${l.clock} ${l.icon} ${l.character}`)).toEqual(['07:00 💢 2', '06:00 🤗 3']);
  });

  it('keeps only the newest lines', () => {
    const events = Array.from({ length: 400 }, (_, i) => event(i * 20, 'hug', `hug ${i}`));
    const days = chronicleDays(events, 150);
    const lines = days.flatMap((d) => d.lines);
    expect(lines).toHaveLength(150);
    expect(lines[0]!.text).toBe('hug 399');
    expect(lines[149]!.text).toBe('hug 250');
    expect(chronicleDays([], 150)).toEqual([]);
  });

  it('has a picture for everything the simulation finds worth remembering', () => {
    const sim = familySim(3);
    sim.run(2 * TICKS_PER_DAY);
    expect(sim.chronicle.length).toBeGreaterThan(0);
    for (const e of sim.chronicle) expect(CHRONICLE_ICONS[e.kind], e.kind).toBeDefined();
    // And for everything else the Chronicle may ever keep.
    for (const kind of NOTABLE) expect(CHRONICLE_ICONS[kind], kind).toBeDefined();
  });

  it('cuts a sentence at the names in it', () => {
    const names = ['Viktor', 'Hana', 'Ema', 'Tom'];
    expect(splitAtNames('Tom gave Hana a hug.', names)).toEqual(['', 'Tom', ' gave ', 'Hana', ' a hug.']);
    expect(splitAtNames('The dishwasher broke.', names)).toEqual(['The dishwasher broke.']);
    // Not inside another word.
    expect(splitAtNames('Tomato soup for Ema', names)).toEqual(['Tomato soup for ', 'Ema', '']);
  });
});

describe('several people in one place', () => {
  it('gives each their own place on shared furniture', () => {
    // Three along a sofa three tiles wide.
    expect([0, 1, 2].map((slot) => slotOffset(slot, 3, 3))).toEqual([-1, 0, 1]);
    // Two sides of a double bed, two on a bench.
    expect([0, 1].map((slot) => slotOffset(slot, 2, 2))).toEqual([-0.5, 0.5]);
    // A chair has one place, in the middle.
    expect(slotOffset(0, 1, 1)).toBe(0);
    // A place that does not exist is the last one, not somewhere off the end.
    expect(slotOffset(5, 2, 2)).toBe(0.5);
  });

  it('moves two people apart who stand too close, each by half', () => {
    const moves = stepAside([
      { x: 5, y: 5 },
      { x: 5.2, y: 5 },
      { x: 9, y: 9 },
    ]);
    expect(moves[0]!.x).toBeCloseTo(-(ELBOW_ROOM - 0.2) / 2);
    expect(moves[1]!.x).toBeCloseTo((ELBOW_ROOM - 0.2) / 2);
    expect(moves[0]!.y).toBeCloseTo(0);
    // Far enough away already.
    expect(moves[2]).toEqual({ x: 0, y: 0 });
  });

  it('leaves the seated where they are, and parts those on the very same spot', () => {
    const [seated, standing] = stepAside([
      { x: 5, y: 5, fixed: true },
      { x: 5, y: 5.1 },
    ]);
    expect(seated).toEqual({ x: 0, y: 0 });
    expect(standing!.y).toBeCloseTo(ELBOW_ROOM - 0.1);

    const people = [
      { x: 3, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 3 },
    ];
    const moved = stepAside(people).map((m, i) => ({ x: people[i]!.x + m.x, y: people[i]!.y + m.y }));
    for (let i = 0; i < moved.length; i++) {
      for (let j = i + 1; j < moved.length; j++) {
        expect(Math.hypot(moved[i]!.x - moved[j]!.x, moved[i]!.y - moved[j]!.y)).toBeGreaterThan(ELBOW_ROOM * 0.8);
      }
    }
  });

  it('lines people up outside the bathroom along the landing, not through a wall', () => {
    const world = familySim(1, false).world;
    const bathroom = world.roomById('bathroom')!;
    const line = queueLine(world, bathroom)!;
    const door = world.doorsOf(bathroom)[0]!;
    const { outside } = world.doorTiles(bathroom, door);
    expect([line.x, line.y]).toEqual([outside.x + 0.5, outside.y + 0.5]);
    // The first in line stands at the door; the others each a step further along.
    expect(queueOffset(line, 0)).toEqual({ x: 0, y: 0 });
    for (const place of [1, 2]) {
      const offset = queueOffset(line, place);
      expect(Math.hypot(offset.x, offset.y)).toBeCloseTo(place * QUEUE_GAP);
      const x = Math.floor(line.x + offset.x);
      const y = Math.floor(line.y + offset.y);
      expect(world.roomAtTile(outside.level, x, y)?.id).toBe('landing');
      expect(world.isWalkable(outside.level, x, y)).toBe(true);
    }
  });
});

describe('speech on the page', () => {
  it('shows the sentence at 1x and when paused, and only topic and tone at speed', () => {
    const sim = familySim(1, false);
    const tom = sim.characters[3]!;
    expect(speechBubble(tom, sim.tick, 1)).toBeNull();
    const said = speak(sim, tom, [{ act: 'Complain', tone: 'sad', content: { subject: person(tom.id), verb: 'feel', object: thing('hunger'), amount: 80 } }])!;
    expect(speechBubble(tom, sim.tick, 1)).toEqual({ text: said.text, icon: '🍽️', tone: TONE_ICONS['sad'] });
    expect(speechBubble(tom, sim.tick, 0)!.text).toBe(said.text);
    expect(speechBubble(tom, sim.tick, 5)).toEqual({ text: '', icon: '🍽️', tone: TONE_ICONS['sad'] });
    expect(speechBubble(tom, sim.tick, 30)!.text).toBe('');
    // A gesture goes after the words, and stands for the tone at speed.
    tom.saying!.gesture = '🙄';
    expect(speechBubble(tom, sim.tick, 1)!.text).toBe(`${said.text} 🙄`);
    expect(speechBubble(tom, sim.tick, 30)!.tone).toBe('🙄');
    // Read, and gone.
    expect(speechBubble(tom, tom.saying!.until, 1)).toBeNull();
  });

  it('has a picture for every tone a thought can have', () => {
    for (const tone of ['neutral', 'warm', 'irritated', 'angry', 'sad', 'playful', 'cold', 'ashamed', 'excited', 'afraid']) expect(TONE_ICONS[tone], tone).toBeDefined();
  });

  it('keeps a transcript of what each person said and heard', () => {
    const sim = familySim(2);
    sim.run(TICKS_PER_DAY);
    for (const c of sim.characters) {
      const lines = talkLines(sim, c, 8);
      expect(lines.length, c.name).toBeGreaterThan(0);
      expect(lines.length).toBeLessThanOrEqual(8);
      // Oldest first, and all of it something they said or were in earshot of.
      for (let i = 1; i < lines.length; i++) expect(lines[i]!.id).toBeGreaterThan(lines[i - 1]!.id);
      for (const line of lines) {
        const u = sim.said.find((s) => s.id === line.id)!;
        expect(u.speaker === c.id || u.heard.includes(c.id)).toBe(true);
        expect(line.overheard).toBe(u.speaker !== c.id && u.to !== c.id);
        expect(line.clock).toMatch(/^\d\d:\d\d$/);
        expect(line.name).toBe(sim.characters[u.speaker]!.name);
      }
    }
  });

  it('gives each of the family a voice of their own, the children highest', () => {
    const [viktor, hana, ema, tom] = familySim(1, false).characters;
    expect(pitchOf(viktor!)).toBeLessThan(pitchOf(hana!));
    expect(pitchOf(hana!)).toBeLessThan(pitchOf(ema!));
    expect(pitchOf(ema!)).toBeLessThan(pitchOf(tom!));
  });

  it('turns a sentence into a few blips: a question rises, a shout is louder', () => {
    const plain = blips('The TV is broken.', 220, 'neutral');
    expect(plain.length).toBeGreaterThanOrEqual(4);
    expect(plain.length).toBeLessThanOrEqual(9);
    for (let i = 1; i < plain.length; i++) expect(plain[i]!.at).toBeGreaterThan(plain[i - 1]!.at);
    for (const pip of plain) {
      expect(pip.hertz).toBeGreaterThan(220 * 0.8);
      expect(pip.hertz).toBeLessThan(220 * 1.25);
    }
    // The same words always sound the same; other words do not.
    expect(blips('The TV is broken.', 220, 'neutral')).toEqual(plain);
    expect(blips('Homework first.', 220, 'neutral').map((p) => p.hertz)).not.toEqual(plain.map((p) => p.hertz));
    const asked = blips('Is the TV broken?', 220, 'neutral');
    expect(asked.at(-1)!.hertz).toBeGreaterThan(220 * 1.05);
    expect(blips('Stop it!', 220, 'angry')[0]!.gain).toBeGreaterThan(plain[0]!.gain);
    expect(blips('I am sorry…', 220, 'ashamed')[0]!.gain).toBeLessThan(plain[0]!.gain);
    // A long speech does not rattle on for ever.
    expect(blips('If I play for one hour, I will do it after, I promise, honestly, really.', 330, 'neutral').length).toBe(9);
    expect(blips('…', 220, 'neutral')).toEqual([]);
  });
});

describe("the Inspector's three tabs in words (docs/design.md section 2.1)", () => {
  /** The family with each in a room of their own, and Tom alone by the vase. */
  function house(): { sim: ReturnType<typeof familySim>; family: [Character, Character, Character, Character] } {
    const sim = familySim(1, false);
    const family = sim.characters as [Character, Character, Character, Character];
    const put = (c: Character, level: number, x: number, y: number): void => {
      c.level = level;
      c.height = level;
      c.x = x + 0.5;
      c.y = y + 0.5;
      c.prevX = c.x;
      c.prevY = c.y;
      c.prevHeight = level;
      c.route = [];
      c.goal = null;
      c.needs = fullNeeds();
    };
    put(family[0], -1, 8, 9);
    put(family[1], 1, 6, 5);
    put(family[2], 1, 13, 4);
    put(family[3], 0, 12, 10);
    return { sim, family };
  }

  it('lays out the character sheet: eight attributes, seven sliders, tastes, hobbies and quirks', () => {
    const { family } = house();
    const [viktor, hana, , tom] = family;
    const attributes = attributeRows(tom);
    expect(attributes.map((a) => a.label)).toEqual(['Strength', 'Agility', 'Endurance', 'Intelligence', 'Charisma', 'Willpower', 'Creativity', 'Perception']);
    for (const a of attributes) {
      expect(a.value).toBeGreaterThanOrEqual(1);
      expect(a.value).toBeLessThanOrEqual(10);
    }
    const sliders = personalityRows(tom);
    expect(sliders.map((p) => p.label)).toEqual(['Extraversion', 'Neatness', 'Activity', 'Playfulness', 'Kindness', 'Calm', 'Curiosity']);
    // A word only where they are far to one side.
    expect(sliders.find((p) => p.label === 'Neatness')).toMatchObject({ value: 15, word: 'messy' });
    expect(sliders.find((p) => p.label === 'Activity')!.word).toBe('restless');
    expect(sliders.find((p) => p.label === 'Kindness')!.word).toBe('');
    expect(tasteLines(viktor)).toEqual(['Likes sausages and a cooked meal', 'Cannot stand leftovers']);
    expect(tasteLines(hana)[1]).toBe('Cannot stand anything out of the bin');
    expect(hobbyLine(viktor).startsWith('rocketry 95 · tinkering 90')).toBe(true);
    expect(quirkLine(tom)).toBe('prankster · daredevil');
    expect(quirkLine(hana)).toBe('');
  });

  it('says what kind of joker they are, where it hurts, and what the family calls them', () => {
    const { sim, family } = house();
    const [viktor, , ema, tom] = family;
    expect(humourLines(sim, viktor)[0]).toMatch(/^Dad jokes · wit \d+ \((sharp|fair|slow on the uptake)\)$/);
    expect(humourLines(sim, ema)[0]).toMatch(/^A tease · wit \d+ \(sharp\)$/);
    expect(humourLines(sim, tom)).toContain('Sore spots: the flood');
    // A nickname that was only tried, then one that stuck.
    sim.nicknames.push({ of: tom.id, by: ema.id, name: 'Captain Flood', from: 'flooded', laughs: 0, stuck: false, tick: sim.tick });
    expect(humourLines(sim, tom)).toContain('Ema has tried calling them Captain Flood');
    sim.nicknames[0]!.stuck = true;
    expect(humourLines(sim, tom)).toContain('Known as Captain Flood (Ema coined it)');
    ema.jokes['callback:flooded:3'] = { times: 3, laughs: 2, last: sim.tick, running: true };
    expect(humourLines(sim, ema).at(-1)).toBe('Has a running joke');
  });

  it('lists everyone they know, with the memory behind the feeling', () => {
    const { sim, family } = house();
    const [viktor, hana, ema, tom] = family;
    const rows = peopleRows(sim, hana);
    expect(rows.map((r) => r.name)).toEqual(['Viktor', 'Ema', 'Tom']);
    expect(rows.map((r) => r.role)).toEqual(['spouse', 'child', 'child']);
    expect(rows[0]).toMatchObject({ id: viktor.id, affinity: 60, trust: 70, because: '' });
    // A wrong not yet settled shows in the word and in the line under it.
    wronged(sim, tom, ema, 'teased', -40, 'Ema called Tom Captain Flood.');
    tom.relations[ema.id]!.affinity = -20;
    tom.relations[ema.id]!.trust = 35.4;
    const row = peopleRows(sim, tom).find((r) => r.id === ema.id)!;
    expect(row.word.endsWith(', sore')).toBe(true);
    expect(row.because).toBe('Ema called Tom Captain Flood. Not settled.');
    expect(row).toMatchObject({ role: 'sibling', affinity: -20, trust: 35 });
  });

  it('shows a secret, who could be told, and what becomes of it once they are', () => {
    const { sim, family } = house();
    const [viktor, hana, ema, tom] = family;
    for (const c of family) expect(storyLine(sim, c)).toBe(`${c.job}.`);
    const vase = sim.world.objects.find((o) => o.type.id === 'vase')!;
    vase.broken = true;
    const deed = commit(sim, tom, 'broke', vase);

    expect(storyLine(sim, tom)).toBe('Schoolboy. Hopes nobody finds out who broke the vase.');
    // The parents would mind; his sister would not, so there is nobody else to tell.
    expect(secretLines(sim, tom)).toEqual([{ deed: deed.id, culprit: tom.id, text: 'Broke the vase. Nobody knows.', tell: [{ id: viktor.id, name: 'Viktor' }, { id: hana.id, name: 'Hana' }] }]);
    for (const other of [viktor, hana, ema]) expect(secretLines(sim, other)).toEqual([]);

    // Ema saw it after all: now she holds his secret, and he knows somebody knows.
    learnCulprit(sim, ema, deed, tom.id, SEEN, 100);
    expect(secretLines(sim, tom)[0]!.text).toBe('Broke the vase. Only Ema knows.');
    expect(secretLines(sim, ema)).toEqual([{ deed: deed.id, culprit: tom.id, text: 'Knows that Tom broke the vase.', tell: [{ id: viktor.id, name: 'Viktor' }, { id: hana.id, name: 'Hana' }] }]);
    expect(storyLine(sim, ema)).toBe('Schoolgirl. Knows that Tom broke the vase, and has not told.');
    expect(beliefLines(sim, ema)).toContain('Tom broke the vase (saw it)');

    // The player gives it away to Hana, as the button in the Mind tab does.
    sim.enqueue({ type: 'tell-deed', character: hana.id, deed: deed.id, culprit: tom.id });
    sim.step();
    expect(beliefLines(sim, hana)).toContain('Tom broke the vase (the Voice said so)');
    expect(sim.events.at(-1)!.text).toBe('The Voice told Hana that Tom broke the vase.');
    // Somebody who minds knows: it is a secret no longer, for him or for her.
    expect(secretLines(sim, tom)).toEqual([]);
    expect(secretLines(sim, ema)).toEqual([]);
    expect(storyLine(sim, tom)).toBe('Schoolboy.');
  });

  it('shows what someone is looking into, and whom they have in mind', () => {
    const { sim, family } = house();
    const [, hana, ema, tom] = family;
    const vase = sim.world.objects.find((o) => o.type.id === 'vase')!;
    vase.broken = true;
    const deed = commit(sim, tom, 'broke', vase);
    expect(caseLines(sim, hana)).toEqual([]);
    // Hana comes down and finds it.
    noticeBroken(sim, hana, vase);
    expect(hana.cases.map((k) => k.deed)).toEqual([deed.id]);
    expect(caseLines(sim, hana)).toHaveLength(1);
    expect(caseLines(sim, hana)[0]).toMatch(/^Who broke the vase\? (No idea yet|Suspects (Tom|Ema|Viktor))\.$/);
    expect(storyLine(sim, hana)).toMatch(/^Nurse\. (Wants to know who broke the vase|Suspects (Tom|Ema|Viktor) of breaking the vase)\.$/);
    // Somebody tells her it was Ema: wrong, and marked as such for the player.
    learnCulprit(sim, hana, deed, ema.id, { kind: 'told', by: tom.id }, 70);
    expect(beliefLines(sim, hana)).toContain('Ema broke the vase (Tom said so) — mistaken');
    expect(caseLines(sim, hana)[0]).toContain('Has asked Tom.');
  });
});
