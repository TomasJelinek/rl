import type { Character } from '../sim/agent/character.ts';
import { describe } from '../sim/agent/life.ts';
import { CRITICAL, NEEDS, NEED_INFO, type Need } from '../sim/agent/needs.ts';
import type { Sim } from '../sim/sim.ts';
import { css, el, setText } from './dom.ts';
import { STRESS_STEPS, conditions, shameWord, stressWord, whoLine, attitudeWord, beliefLines, desireLines, fearLines, memoryLines, reasoningLine, talkLines } from './words.ts';

/** How many of the options a character weighed are shown. */
/** How often the Mind part is read again, in real milliseconds. */
const MIND_REFRESH = 400;
const SHOWN_OPTIONS = 3;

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

interface RelationRow {
  fill: HTMLElement;
  value: HTMLElement;
}

/**
 * The Inspector's front page (docs/design.md section 2.1): who this is, what they
 * are doing and why, their needs, their mood, Stress and Shame, how they stand
 * with the others, and what they just weighed. It only reads the simulation.
 *
 * Every section folds away at a click on its heading, and the panel scrolls
 * if it is still taller than the window.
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
  private readonly sentence = el('div', 'sentence');
  private readonly states = el('div', 'states');
  private readonly needs = new Map<Need, NeedRow>();
  private readonly mood = el('div', 'mood-line');
  private readonly stress: Meter;
  private readonly shame: Meter;
  private readonly reasons = el('div', 'reasons');
  private readonly family = el('div', 'family');
  private readonly relations = new Map<number, RelationRow>();
  private readonly options = el('div', 'options');
  private readonly mind = el('div', 'mind');
  private readonly talk = el('div', 'talk');
  private lastTalk = '';
  private readonly roles = new Map<number, { span: HTMLElement; role: string }>();
  private lastMind = '';
  private mindAt = -Infinity;
  private shownFor = -1;
  private lastStates = '';
  private lastReasons = '';
  private lastOptions = '';
  private readonly sim: Sim;
  private readonly onPick: (id: number) => void;

  constructor(root: HTMLElement, sim: Sim, onClose: () => void, onPick: (id: number) => void = () => {}) {
    this.sim = sim;
    this.onPick = onPick;

    const header = el('div', 'who');
    const portrait = el('div', 'portrait');
    portrait.append(this.shirt, this.head, this.hair);
    const text = el('div', 'who-text');
    text.append(this.name, this.about);
    const close = el('button', 'close', '✕');
    close.title = 'Close (Esc)';
    close.addEventListener('click', onClose);
    header.append(portrait, text, close);

    const how = el('div', 'how');
    how.append(this.sentence, this.states);

    this.progressBar.append(this.progress);
    const now = el('div', 'section');
    now.append(this.doing, this.why, this.progressBar);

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

    this.box.append(
      header,
      this.hook,
      how,
      now,
      section('Needs', needs),
      section('Mood', feelings),
      section('Family', this.family),
      section('Mind', this.mind),
      section('Talk', this.talk),
      section('Weighed just now', this.options),
    );
    this.box.hidden = true;
    root.append(this.box);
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
      setText(this.about, `${c.age} · ${c.job}`);
      setText(this.hook, whoLine(c));
      this.buildFamily(c);
    }

    setText(this.sentence, summary(c));
    // Only when they apply: a meltdown, an illness, too much or too little energy.
    const states = conditions(c);
    const statesKey = states.join('|');
    if (statesKey !== this.lastStates) {
      this.lastStates = statesKey;
      this.states.replaceChildren(...states.map((line) => el('div', 'state', line)));
    }

    setText(this.doing, `${c.name} is ${describe(this.sim, c)}.`);
    const task = c.task;
    setText(this.why, task ? `Why: ${task.why}` : 'Why: nothing needs doing');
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

    for (const [id, row] of this.relations) {
      const affinity = Math.round(c.relations[id]?.affinity ?? 0);
      // The bar starts in the middle: liking grows to the right, dislike to the left.
      row.fill.style.left = `${affinity >= 0 ? 50 : 50 + affinity / 2}%`;
      row.fill.style.width = `${Math.abs(affinity) / 2}%`;
      const state = affinity < 0 ? 'fill cold' : 'fill';
      if (row.fill.className !== state) row.fill.className = state;
      setText(row.value, signed(affinity));
    }

    // The mind changes slowly, and reading it costs a little: a few times a second is plenty.
    const now = performance.now();
    if (now - this.mindAt >= MIND_REFRESH) {
      this.mindAt = now;
      for (const [id, role] of this.roles) setText(role.span, `${role.role} · ${attitudeWord(this.sim, c, this.sim.characters[id]!)}`);
      const parts: [string, string[]][] = [
        ['Wants', desireLines(c)],
        ['Dreads', fearLines(c)],
        ['Believes', beliefLines(this.sim, c)],
        ['Remembers', memoryLines(this.sim, c)],
      ];
      const thinking = reasoningLine(this.sim, c);
      if (thinking) parts.push(['Thinking', [thinking]]);
      const mindKey = parts.map(([label, lines]) => `${label}:${lines.join(';')}`).join('|');
      if (mindKey !== this.lastMind) {
        this.lastMind = mindKey;
        const rows: HTMLElement[] = [];
        for (const [label, lines] of parts) {
          if (lines.length === 0) continue;
          rows.push(el('div', 'mind-label', label));
          for (const line of lines) rows.push(el('div', 'mind-line', line));
        }
        if (rows.length === 0) rows.push(el('div', 'option none', 'Nothing on their mind.'));
        this.mind.replaceChildren(...rows);
      }
    }

    // What they said and heard last: the newest at the bottom, as in a chat.
    const lines = talkLines(this.sim, c);
    const talkKey = `${c.id}:${lines.length}:${lines[lines.length - 1]?.id ?? -1}`;
    if (talkKey !== this.lastTalk) {
      this.lastTalk = talkKey;
      if (lines.length === 0) this.talk.replaceChildren(el('div', 'option none', 'Not a word yet.'));
      else {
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

    const shown = c.options.slice(0, SHOWN_OPTIONS);
    const optionsKey = shown.map((o) => `${o.label}:${o.score.toFixed(1)}:${o.why}`).join('|') + `|${task?.object}:${task?.person}:${task?.action}`;
    if (optionsKey !== this.lastOptions) {
      this.lastOptions = optionsKey;
      if (shown.length === 0) this.options.replaceChildren(el('div', 'option none', 'Nothing yet.'));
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

  /** One row for each of the others: name in their colour, what they are to this person, and how well liked. */
  private buildFamily(c: Character): void {
    this.relations.clear();
    this.roles.clear();
    this.mindAt = -Infinity;
    const rows: HTMLElement[] = [];
    for (const other of this.sim.characters) {
      const relation = c.relations[other.id];
      if (!relation) continue;
      const row = el('button', 'relation');
      row.title = `Show ${other.name}`;
      row.style.setProperty('--who', css(other.color));
      const bar = el('div', 'bar affinity');
      const fill = el('div', 'fill');
      const value = el('div', 'need-value');
      bar.append(fill);
      const role = el('span', 'relation-role', relation.role);
      this.roles.set(other.id, { span: role, role: relation.role });
      row.append(el('span', 'relation-name', other.name), role, bar, value);
      row.addEventListener('click', () => this.onPick(other.id));
      this.relations.set(other.id, { fill, value });
      rows.push(row);
    }
    if (rows.length === 0) rows.push(el('div', 'option none', 'Nobody yet.'));
    this.family.replaceChildren(...rows);
  }
}

/** A part of the panel under a heading. A click on the heading folds it away. */
function section(title: string, content: HTMLElement): HTMLElement {
  const box = el('div', 'section');
  const heading = el('button', 'label fold', title);
  heading.title = 'Fold away or open';
  heading.addEventListener('click', () => box.classList.toggle('closed'));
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
