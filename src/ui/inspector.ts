import type { Character } from '../sim/agent/character.ts';
import { describe } from '../sim/agent/life.ts';
import { CRITICAL, NEEDS, NEED_INFO, type Need } from '../sim/agent/needs.ts';
import type { Sim } from '../sim/sim.ts';
import { css, el, setText } from './dom.ts';
import { dreamLines, lifeConditions, pocketLine, skillRows, type Mark } from './life.ts';
import {
  STRESS_STEPS,
  attributeRows,
  beliefLines,
  carryLines,
  caseLines,
  conditions,
  desireLines,
  fearLines,
  hobbyLine,
  humourLines,
  memoryLines,
  peopleRows,
  personalityRows,
  quirkLine,
  reasoningLine,
  secretLines,
  shameWord,
  storyLine,
  stressWord,
  talkLines,
  tasteLines,
  voiceLines,
} from './words.ts';
import { canJudge } from '../sim/voice/voice.ts';

/** How often the slow parts (the story line and the three tabs) are read again, in real milliseconds. */
const MIND_REFRESH = 400;
/** How many of the options a character weighed are shown. */
const SHOWN_OPTIONS = 3;
/** How many memories the Mind tab lists. */
const SHOWN_MEMORIES = 8;

/** The front page and the three tabs of section 2.1. */
const TABS = ['now', 'character', 'people', 'mind'] as const;
type Tab = (typeof TABS)[number];
const TAB_NAMES: Record<Tab, string> = { now: 'Now', character: 'Character', people: 'People', mind: 'Mind' };

/** A word for a mood between -100 and +100. */
export function moodWord(mood: number): string {
  if (mood >= 60) return 'delighted';
  if (mood >= 25) return 'cheerful';
  if (mood >= -10) return 'all right';
  if (mood >= -40) return 'grumpy';
  return 'miserable';
}

/** One plain sentence about how someone is: "Viktor is all right, but tired." */
export function summary(c: Character): string {
  let lowest: Need = NEEDS[0];
  for (const need of NEEDS) if (c.needs[need] < c.needs[lowest]) lowest = need;
  const word = moodWord(c.mood);
  if (c.needs[lowest] >= 40) return `${c.name} is ${word}.`;
  const very = c.needs[lowest] < CRITICAL ? 'very ' : '';
  const joiner = c.mood >= -10 ? 'but' : 'and';
  return `${c.name} is ${word}, ${joiner} ${very}${NEED_INFO[lowest].low}.`;
}

function signed(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

interface NeedRow {
  fill: HTMLElement;
  value: HTMLElement;
  row: HTMLElement;
}

/** A bar with its number and a word for it: Stress and Shame. */
interface Meter {
  row: HTMLElement;
  fill: HTMLElement;
  value: HTMLElement;
  word: HTMLElement;
}

/**
 * The Inspector (docs/design.md section 2.1). Above everything: who this is and
 * one sentence about what is on their mind. Then four pages, one shown at a time:
 *
 *   Now        what they are doing and why, needs, mood, Stress and Shame,
 *              and the options they just weighed
 *   Character  attributes, personality, quirks, hobbies, tastes, skills,
 *              desires, fears and sense of humour
 *   People     everyone they know: Affinity, Trust, an attitude in a word,
 *              and the memory that explains it
 *   Mind       what they are thinking, looking into, hiding, believing and
 *              remembering, and what was said last
 *
 * It only reads the simulation, but for one thing: the player sees every secret
 * and can reveal it, which goes in as a command like any other.
 *
 * Sections fold away at a click on their heading, and the panel scrolls if it
 * is still taller than the window.
 */
export class Inspector {
  private readonly box = el('div', 'inspector panel');
  private readonly shirt = el('div', 'p-shirt');
  private readonly head = el('div', 'p-head');
  private readonly hair = el('div', 'p-hair');
  private readonly name = el('div', 'who-name');
  private readonly about = el('div', 'who-about');
  private readonly hook = el('div', 'who-hook');
  private readonly doing = el('div', 'doing');
  private readonly why = el('div', 'why');
  private readonly progress = el('div', 'fill');
  private readonly progressBar = el('div', 'bar progress');
  private readonly judgeRow = el('div', 'judge');
  private readonly judged = el('span', 'judge-what');
  private readonly sentence = el('div', 'sentence');
  private readonly states = el('div', 'states');
  private readonly needs = new Map<Need, NeedRow>();
  private readonly mood = el('div', 'mood-line');
  private readonly stress: Meter;
  private readonly shame: Meter;
  private readonly reasons = el('div', 'reasons');
  private readonly options = el('div', 'options');
  private readonly sheet = el('div', 'sheet');
  private readonly people = el('div', 'people');
  private readonly mind = el('div', 'mind');
  private readonly talk = el('div', 'talk');
  private readonly pages = new Map<Tab, HTMLElement>();
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private tab: Tab = 'now';
  private lastTalk = '';
  private lastSheet = '';
  private lastPeople = '';
  private lastMind = '';
  private slowAt = -Infinity;
  private shownFor = -1;
  private lastStates = '';
  private lastReasons = '';
  private lastOptions = '';
  private readonly sim: Sim;
  private readonly onPick: (id: number) => void;
  private readonly marks: MarkBook;
  private readonly money = el('div', 'who-about');
  private readonly heart = el('button', 'mark-button', '♥');
  private readonly thumb = el('button', 'mark-button', '👎');

  constructor(root: HTMLElement, sim: Sim, onClose: () => void, onPick: (id: number) => void = () => {}, marks: MarkBook = { all: () => ({}), toggle: () => {} }) {
    this.sim = sim;
    this.onPick = onPick;
    this.marks = marks;

    const header = el('div', 'who');
    const portrait = el('div', 'portrait');
    portrait.append(this.shirt, this.head, this.hair);
    const text = el('div', 'who-text');
    text.append(this.name, this.about, this.money);
    // A heart for a favourite, a thumbs-down for a villain: the marked come with alerts (section 2).
    this.heart.title = 'A favourite: first in the row of people, and you are told what happens to them';
    this.thumb.title = 'A villain: last in the row of people, and you are told what they get up to';
    this.heart.addEventListener('click', () => this.shownFor >= 0 && this.marks.toggle(this.shownFor, 'favourite'));
    this.thumb.addEventListener('click', () => this.shownFor >= 0 && this.marks.toggle(this.shownFor, 'villain'));
    const close = el('button', 'close', '✕');
    close.title = 'Close (Esc)';
    close.addEventListener('click', onClose);
    header.append(portrait, text, this.heart, this.thumb, close);

    const how = el('div', 'how');
    how.append(this.sentence, this.states);

    this.progressBar.append(this.progress);
    // Praise or a scolding for what they have just finished (section 9.7).
    const praise = el('button', 'judge-button', '👍 Praise');
    praise.title = 'They will do it a little more readily from now on';
    praise.addEventListener('click', () => this.shownFor >= 0 && this.sim.enqueue({ type: 'praise', character: this.shownFor }));
    const scold = el('button', 'judge-button', '👎 Scold');
    scold.title = 'They will do it a little less readily from now on. It adds a little Stress';
    scold.addEventListener('click', () => this.shownFor >= 0 && this.sim.enqueue({ type: 'scold', character: this.shownFor }));
    this.judgeRow.append(this.judged, praise, scold);
    this.judgeRow.hidden = true;
    const now = el('div', 'section');
    now.append(this.doing, this.why, this.progressBar, this.judgeRow);

    const needs = el('div', 'needs');
    for (const need of NEEDS) {
      const row = el('div', 'need');
      const bar = el('div', 'bar');
      const fill = el('div', 'fill');
      const value = el('div', 'need-value');
      bar.append(fill);
      row.append(el('div', 'need-name', NEED_INFO[need].label), bar, value);
      needs.append(row);
      this.needs.set(need, { fill, value, row });
    }

    this.stress = meter('Stress', true);
    this.shame = meter('Shame', false);
    const feelings = el('div', 'feelings');
    feelings.append(this.mood, this.stress.row, this.shame.row, this.reasons);

    const bar = el('div', 'tabs');
    for (const tab of TABS) {
      const button = el('button', 'tab', TAB_NAMES[tab]);
      button.addEventListener('click', () => this.show(tab));
      this.tabs.set(tab, button);
      bar.append(button);
    }

    this.pages.set('now', page(how, now, section('Needs', needs), section('Mood', feelings), section('Weighed just now', this.options)));
    this.pages.set('character', page(this.sheet));
    this.pages.set('people', page(this.people));
    this.pages.set('mind', page(this.mind, section('Talk', this.talk)));

    this.box.append(header, this.hook, bar, ...this.pages.values());
    this.show('now');
    this.box.hidden = true;
    root.append(this.box);
  }

  /** Turns to one of the four pages. The page stays as the player moves from one person to the next. */
  private show(tab: Tab): void {
    this.tab = tab;
    for (const [name, button] of this.tabs) button.classList.toggle('on', name === tab);
    for (const [name, box] of this.pages) box.hidden = name !== tab;
    // Read it now, not at the next slow turn.
    this.slowAt = -Infinity;
  }

  /** Shows the character with this id, or hides the panel for null. Called every frame. */
  update(selected: number | null): void {
    const c = selected === null ? undefined : this.sim.characters[selected];
    if (!c) {
      this.box.hidden = true;
      this.shownFor = -1;
      return;
    }
    this.box.hidden = false;
    if (this.shownFor !== c.id) {
      this.shownFor = c.id;
      this.box.style.setProperty('--who', css(c.color));
      this.shirt.style.background = css(c.look.shirt);
      this.head.style.background = css(c.look.skin);
      this.hair.style.background = css(c.look.hair);
      setText(this.name, `${c.name} ${c.surname}`);
      // The job is the first word of the story line below.
      setText(this.about, `${c.age} years old`);
      this.slowAt = -Infinity;
    }

    // What changes slowly, and costs a little to read: a few times a second is plenty.
    const clock = performance.now();
    if (clock - this.slowAt >= MIND_REFRESH) {
      this.slowAt = clock;
      setText(this.hook, storyLine(this.sim, c));
      this.money.hidden = this.sim.life === null;
      setText(this.money, pocketLine(this.sim, c));
      if (this.tab === 'character') this.showSheet(c);
      else if (this.tab === 'people') this.showPeople(c);
      else if (this.tab === 'mind') this.showMind(c);
    }
    const mark = this.marks.all()[c.id];
    this.heart.classList.toggle('on', mark === 'favourite');
    this.thumb.classList.toggle('on', mark === 'villain');
    if (this.tab === 'mind') this.showTalk(c);
    if (this.tab !== 'now') return;

    setText(this.sentence, summary(c));
    // Only when they apply: a meltdown, an illness, too much or too little energy.
    const states = [...lifeConditions(this.sim, c), ...conditions(c)];
    const statesKey = states.join('|');
    if (statesKey !== this.lastStates) {
      this.lastStates = statesKey;
      this.states.replaceChildren(...states.map((line) => el('div', 'state', line)));
    }

    setText(this.doing, `${c.name} is ${describe(this.sim, c)}.`);
    const task = c.task;
    setText(this.why, c.away ? 'Why: it is that time of the week' : task ? `Why: ${task.why}` : 'Why: nothing needs doing');
    const judging = canJudge(this.sim, c);
    this.judgeRow.hidden = !judging;
    if (judging) setText(this.judged, `Just finished ${c.lastDone!.doing}:`);
    this.progressBar.hidden = !task || task.phase !== 'doing';
    if (task && task.phase === 'doing') {
      this.progress.style.width = `${Math.round((1 - task.ticksLeft / task.totalTicks) * 100)}%`;
    }

    let needsSum = 0;
    for (const need of NEEDS) {
      const value = c.needs[need];
      needsSum += value;
      const row = this.needs.get(need)!;
      const shown = Math.round(value);
      row.fill.style.width = `${shown}%`;
      setText(row.value, String(shown));
      const state = value < CRITICAL ? 'need critical' : value < 40 ? 'need low' : 'need';
      if (row.row.className !== state) row.row.className = state;
    }

    setText(this.mood, `${signed(c.mood)} · ${moodWord(c.mood)}`);
    showMeter(this.stress, c.stress, stressWord(c.stress), c.stress >= 75 ? 'fill high' : c.stress >= 50 ? 'fill raised' : c.stress >= 25 ? 'fill some' : 'fill');
    showMeter(this.shame, c.shame, shameWord(c.shame), 'fill shame');
    // The reasons: how the needs stand on average, then every passing feeling,
    // then what Stress and Shame take away.
    const reasons: [string, string][] = [['how the needs stand', signed((needsSum / NEEDS.length - 50) * 2)]];
    for (const m of c.moodlets) reasons.push([m.label, signed(m.value)]);
    if (c.stress >= 2.5) reasons.push(['the strain', signed(-c.stress * 0.2)]);
    if (c.shame >= 3.4) reasons.push(['the shame', signed(-c.shame * 0.15)]);
    const reasonsKey = reasons.map((r) => r.join(':')).join('|');
    if (reasonsKey !== this.lastReasons) {
      this.lastReasons = reasonsKey;
      this.reasons.replaceChildren(
        ...reasons.map(([label, value]) => {
          const row = el('div', value.startsWith('-') ? 'reason bad' : 'reason');
          row.append(el('span', '', label), el('span', 'reason-value', value));
          return row;
        }),
      );
    }

    // Nothing is weighed while somebody is out.
    const shown = c.away ? [] : c.options.slice(0, SHOWN_OPTIONS);
    const optionsKey = shown.map((o) => `${o.label}:${o.score.toFixed(1)}:${o.why}`).join('|') + `|${task?.object}:${task?.person}:${task?.action}:${c.away !== null}`;
    if (optionsKey !== this.lastOptions) {
      this.lastOptions = optionsKey;
      if (shown.length === 0) this.options.replaceChildren(el('div', 'option none', c.away ? 'Not at home.' : 'Nothing yet.'));
      else {
        this.options.replaceChildren(
          ...shown.map((o) => {
            const chosen = task !== null && task.object === o.object && task.person === o.person && task.action === o.action;
            const row = el('div', chosen ? 'option chosen' : 'option');
            row.append(el('span', 'option-label', `${chosen ? '▸ ' : ''}${o.label}`), el('span', 'option-why', o.why), el('span', 'option-score', o.score.toFixed(1)));
            return row;
          }),
        );
      }
    }
  }

  /** The Character tab: what they are made of. It hardly changes, so it is built again only when it does. */
  private showSheet(c: Character): void {
    const attributes = attributeRows(c);
    const personality = personalityRows(c);
    const skills: [string, number][] = skillRows(c).map((row) => [row.label, row.value]);
    const lists: [string, string[]][] = [
      ['Quirks', c.quirks.length > 0 ? [quirkLine(c)] : []],
      ['Hobbies', Object.keys(c.hobbies).length > 0 ? [hobbyLine(c)] : []],
      ['Tastes', tasteLines(c)],
      ['Wants', desireLines(c)],
      ['Dreads', fearLines(c)],
      ['Humour', humourLines(this.sim, c)],
    ];
    const key = [
      c.id,
      attributes.map((a) => a.value).join(','),
      personality.map((p) => Math.round(p.value)).join(','),
      skills.map(([, value]) => value.toFixed(1)).join(','),
      lists.map(([label, lines]) => `${label}:${lines.join(';')}`).join('|'),
    ].join('#');
    if (key === this.lastSheet) return;
    this.lastSheet = key;

    const grid = el('div', 'attributes');
    for (const a of attributes) grid.append(gauge(a.label, a.value * 10, String(a.value)));
    const sliders = el('div', 'sliders');
    for (const p of personality) sliders.append(gauge(p.label, p.value, String(Math.round(p.value)), p.word || ' '));
    const skillBox = el('div', 'sliders');
    for (const [label, value] of skills) skillBox.append(gauge(label, value * 10, Number.isInteger(value) ? String(value) : value.toFixed(1), ' '));

    const rows: HTMLElement[] = [section('Attributes', grid), section('Personality', sliders), section('Skills', skillBox)];
    for (const [label, lines] of lists) {
      if (lines.length === 0) continue;
      rows.push(section(label, linesBox(lines)));
    }
    this.sheet.replaceChildren(...rows);
  }

  /** The People tab: one block for each of the others. A click on a name shows that person. */
  private showPeople(c: Character): void {
    const rows = peopleRows(this.sim, c);
    const key = `${c.id}#${rows.map((r) => `${r.id}:${r.affinity}:${r.trust}:${r.word}:${r.because}`).join('|')}`;
    if (key === this.lastPeople) return;
    this.lastPeople = key;
    if (rows.length === 0) {
      this.people.replaceChildren(el('div', 'option none', 'Nobody yet.'));
      return;
    }
    this.people.replaceChildren(
      ...rows.map((r) => {
        const other = this.sim.characters[r.id]!;
        const box = el('div', 'known');
        box.style.setProperty('--who', css(other.color));
        const head = el('div', 'known-head');
        const name = el('button', 'known-name', r.name);
        name.title = `Show ${r.name}`;
        name.addEventListener('click', () => this.onPick(r.id));
        head.append(name, el('span', 'known-role', `${r.role} · ${r.word}`));

        // Affinity runs from -100 to +100, so its bar starts in the middle: liking grows to the right, dislike to the left.
        const affinity = el('div', 'meter');
        const bar = el('div', 'bar affinity');
        const fill = el('div', r.affinity < 0 ? 'fill cold' : 'fill');
        fill.style.left = `${r.affinity >= 0 ? 50 : 50 + r.affinity / 2}%`;
        fill.style.width = `${Math.abs(r.affinity) / 2}%`;
        bar.append(fill);
        affinity.append(el('div', 'need-name', 'Affinity'), bar, el('div', 'need-value', signed(r.affinity)));

        box.append(head, affinity, gauge('Trust', r.trust, String(r.trust), '', r.trust < 40 ? 'fill low' : 'fill trust'));
        if (r.because) box.append(el('div', 'known-because', r.because));
        return box;
      }),
    );
  }

  /** The Mind tab: what they think, look into, hide, believe and remember. */
  private showMind(c: Character): void {
    const thinking = reasoningLine(this.sim, c);
    const secrets = secretLines(this.sim, c);
    const parts: [string, string[]][] = [
      ['Thinking', thinking ? [thinking] : []],
      ['Looking into', caseLines(this.sim, c)],
      ['Carries', carryLines(this.sim, c)],
      ['Last night', dreamLines(c)],
      ['Believes', beliefLines(this.sim, c)],
      ['Remembers', memoryLines(this.sim, c, SHOWN_MEMORIES)],
      ['The Voice', voiceLines(this.sim, c)],
    ];
    const key = [
      c.id,
      secrets.map((s) => `${s.deed}:${s.text}:${s.tell.map((t) => t.id).join(',')}`).join(';'),
      parts.map(([label, lines]) => `${label}:${lines.join(';')}`).join('|'),
    ].join('#');
    if (key === this.lastMind) return;
    this.lastMind = key;

    const rows: HTMLElement[] = [];
    const add = (label: string, lines: string[]): void => {
      if (lines.length === 0) return;
      rows.push(el('div', 'mind-label', label));
      for (const line of lines) rows.push(el('div', 'mind-line', line));
    };
    add(parts[0]![0], parts[0]![1]);
    add(parts[1]![0], parts[1]![1]);
    if (secrets.length > 0) {
      rows.push(el('div', 'mind-label', 'Secrets'));
      for (const secret of secrets) {
        const row = el('div', 'mind-line secret');
        row.append(el('span', '', secret.text));
        // The player sees every secret and can reveal it (section 2.1): the Voice tells whoever would mind.
        for (const to of secret.tell) {
          const tell = el('button', 'tell', `tell ${to.name}`);
          tell.title = `The Voice tells ${to.name} who did it`;
          tell.addEventListener('click', () => this.sim.enqueue({ type: 'tell-deed', character: to.id, deed: secret.deed, culprit: secret.culprit }));
          row.append(tell);
        }
        rows.push(row);
      }
    }
    // Everything after the secrets, in the order given: carried, dreamt, believed, remembered, and the Voice.
    for (const [label, lines] of parts.slice(2)) add(label, lines);
    if (rows.length === 0) rows.push(el('div', 'option none', 'Nothing on their mind.'));
    this.mind.replaceChildren(...rows);
  }

  /** What they said and heard last: the newest at the bottom, as in a chat. */
  private showTalk(c: Character): void {
    const lines = talkLines(this.sim, c);
    const key = `${c.id}:${lines.length}:${lines[lines.length - 1]?.id ?? -1}`;
    if (key === this.lastTalk) return;
    this.lastTalk = key;
    if (lines.length === 0) {
      this.talk.replaceChildren(el('div', 'option none', 'Not a word yet.'));
      return;
    }
    this.talk.replaceChildren(
      ...lines.map((line) => {
        const row = el('div', line.overheard ? 'talk-line overheard' : 'talk-line');
        const who = el('span', 'talk-who', line.name);
        who.style.color = css(this.sim.characters[line.speaker]!.color);
        row.title = `${line.clock} · ${line.name}${line.to ? ` to ${line.to}` : ', to nobody'}${line.overheard ? ' (overheard)' : ''}`;
        row.append(who, el('span', 'talk-text', line.text));
        return row;
      }),
    );
  }
}

/** One of the four pages. */
function page(...content: HTMLElement[]): HTMLElement {
  const box = el('div', 'page');
  box.append(...content);
  return box;
}

function linesBox(lines: readonly string[]): HTMLElement {
  const box = el('div', 'lines');
  for (const line of lines) box.append(el('div', 'mind-line', line));
  return box;
}

/** A name, a bar filled to so many percent, the number, and perhaps a word for it. */
function gauge(name: string, percent: number, value: string, word = '', state = 'fill trait'): HTMLElement {
  const row = el('div', 'meter gauge');
  const bar = el('div', 'bar');
  const fill = el('div', state);
  fill.style.width = `${Math.max(0, Math.min(100, Math.round(percent)))}%`;
  bar.append(fill);
  row.append(el('div', 'gauge-name', name), bar, el('div', 'need-value', value));
  if (word) row.append(el('div', 'gauge-word', word));
  return row;
}

/** Hearts and thumbs-down: who has one, and how one is given or taken back. */
export interface MarkBook {
  all(): Readonly<Record<number, Mark>>;
  toggle(id: number, mark: Mark): void;
}

/** The headings the player has folded away. Kept by title, so a part that is built again stays folded. */
const folded = new Set<string>();

/** A part of the panel under a heading. A click on the heading folds it away. */
function section(title: string, content: HTMLElement): HTMLElement {
  const box = el('div', folded.has(title) ? 'section closed' : 'section');
  const heading = el('button', 'label fold', title);
  heading.title = 'Fold away or open';
  heading.addEventListener('click', () => {
    if (box.classList.toggle('closed')) folded.add(title);
    else folded.delete(title);
  });
  box.append(heading, content);
  return box;
}

function meter(name: string, steps: boolean): Meter {
  const row = el('div', 'meter');
  const bar = el('div', 'bar');
  const fill = el('div', 'fill');
  const value = el('div', 'need-value');
  const word = el('div', 'meter-word');
  bar.append(fill);
  // The steps of the Stress table (section 4.7), marked faintly.
  if (steps) {
    for (const step of STRESS_STEPS) {
      const tick = el('i', 'tick');
      tick.style.left = `${step}%`;
      bar.append(tick);
    }
  }
  row.append(el('div', 'need-name', name), bar, value, word);
  return { row, fill, value, word };
}

function showMeter(meter: Meter, amount: number, word: string, state: string): void {
  const shown = Math.round(amount);
  meter.fill.style.width = `${shown}%`;
  if (meter.fill.className !== state) meter.fill.className = state;
  setText(meter.value, String(shown));
  setText(meter.word, word);
}
