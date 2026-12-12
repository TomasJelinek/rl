import type { Character } from '../sim/agent/character.ts';
import { describe } from '../sim/agent/life.ts';
import { CRITICAL, NEEDS, NEED_INFO, type Need } from '../sim/agent/needs.ts';
import type { Sim } from '../sim/sim.ts';
import { css, el, setText } from './dom.ts';

/** How many of the options a character weighed are shown. */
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

/**
 * The Inspector's front page (docs/DESIGN.md section 9.2): who this is, what they
 * are doing and why, their needs, their mood, and what they just weighed.
 * It only reads the simulation.
 */
export class Inspector {
  private readonly box = el('div', 'inspector panel');
  private readonly shirt = el('div', 'p-shirt');
  private readonly head = el('div', 'p-head');
  private readonly hair = el('div', 'p-hair');
  private readonly name = el('div', 'who-name');
  private readonly about = el('div', 'who-about');
  private readonly doing = el('div', 'doing');
  private readonly why = el('div', 'why');
  private readonly progress = el('div', 'fill');
  private readonly progressBar = el('div', 'bar progress');
  private readonly sentence = el('div', 'sentence');
  private readonly needs = new Map<Need, NeedRow>();
  private readonly mood = el('div', 'mood-line');
  private readonly reasons = el('div', 'reasons');
  private readonly options = el('div', 'options');
  private shownFor = -1;
  private lastReasons = '';
  private lastOptions = '';
  private readonly sim: Sim;

  constructor(root: HTMLElement, sim: Sim, onClose: () => void) {
    this.sim = sim;

    const header = el('div', 'who');
    const portrait = el('div', 'portrait');
    portrait.append(this.shirt, this.head, this.hair);
    const text = el('div', 'who-text');
    text.append(this.name, this.about);
    const close = el('button', 'close', '✕');
    close.title = 'Close (Esc)';
    close.addEventListener('click', onClose);
    header.append(portrait, text, close);

    this.progressBar.append(this.progress);
    const now = el('div', 'section');
    now.append(this.doing, this.why, this.progressBar);

    const needs = el('div', 'section');
    needs.append(el('div', 'label', 'Needs'));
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

    const mood = el('div', 'section');
    mood.append(el('div', 'label', 'Mood'), this.mood, this.reasons);

    const options = el('div', 'section');
    options.append(el('div', 'label', 'Weighed just now'), this.options);

    this.box.append(header, this.sentence, now, needs, mood, options);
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
      this.shirt.style.background = css(c.look.shirt);
      this.head.style.background = css(c.look.skin);
      this.hair.style.background = css(c.look.hair);
      setText(this.name, `${c.name} ${c.surname}`);
      setText(this.about, `${c.age} · ${c.job}`);
    }

    setText(this.sentence, summary(c));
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
    // The reasons: how the needs stand on average, then every passing feeling.
    const reasons: [string, string][] = [['how the needs stand', signed((needsSum / NEEDS.length - 50) * 2)]];
    for (const m of c.moodlets) reasons.push([m.label, signed(m.value)]);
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

    const shown = c.options.slice(0, SHOWN_OPTIONS);
    const optionsKey = shown.map((o) => `${o.label}:${o.score.toFixed(1)}:${o.why}`).join('|') + `|${task?.object}:${task?.action}`;
    if (optionsKey !== this.lastOptions) {
      this.lastOptions = optionsKey;
      if (shown.length === 0) this.options.replaceChildren(el('div', 'option none', 'Nothing yet.'));
      else {
        this.options.replaceChildren(
          ...shown.map((o) => {
            const chosen = task !== null && task.object === o.object && task.action === o.action;
            const row = el('div', chosen ? 'option chosen' : 'option');
            row.append(el('span', 'option-label', `${chosen ? '▸ ' : ''}${o.label}`), el('span', 'option-why', o.why), el('span', 'option-score', o.score.toFixed(1)));
            return row;
          }),
        );
      }
    }
  }
}
