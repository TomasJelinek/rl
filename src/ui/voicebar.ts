import type { Sim } from '../sim/sim.ts';
import { accepts, chipIcon, chipText, kindOf, sentence, suggest, type SentenceKind, type Suggestion, type VoiceToken } from '../sim/voice/grammar.ts';
import { appealChoices, preview } from '../sim/voice/voice.ts';
import type { WorldObject } from '../sim/world/types.ts';
import { el, setText } from './dom.ts';

/** How many suggestions are shown at once. The rest come up as letters are typed. */
const SHOWN = 9;
const REFRESH_MS = 500;
const MAX_HISTORY = 30;

/** What each kind of sentence does, for the line under the bar while it is being put together (section 9.2). */
const KIND_HINT: Record<SentenceKind, string> = {
  command: 'A command: always obeyed, but it may add Stress.',
  tell: 'A statement: it becomes a belief, as far as the Voice is trusted.',
  ask: 'A question: answered from what they believe, truthfully or not.',
  promise: 'A promise: a deal with the Voice, which the Voice then has to keep.',
};

/** Something in the world that was clicked while the bar was open. */
export interface WorldClick {
  character: number | null;
  object: WorldObject | null;
  room: string | null;
}

/**
 * The Voice bar (docs/design.md section 9.2): guided typing. The line takes
 * only sentences the characters understand: every chip comes from the list
 * of what can come next, by typing, by picking, or by clicking the world.
 */
export class VoiceBar {
  private readonly box = el('div', 'voicebar panel');
  private readonly to = el('div', 'voice-to');
  private readonly chips = el('div', 'voice-chips');
  private readonly input = el('input', 'voice-input');
  private readonly list = el('div', 'voice-list');
  private readonly hint = el('div', 'voice-hint');
  private readonly sim: Sim;
  private readonly selected: () => number | null;
  private tokens: VoiceToken[] = [];
  private options: Suggestion[] = [];
  private complete = false;
  private marked = 0;
  private listener = -1;
  /** What was said before, oldest first; the up arrow goes back through it. */
  private readonly history: VoiceToken[][] = [];
  private historyAt = -1;
  private refreshedAt = -Infinity;
  private lastList = '';
  private lastChips = '';

  constructor(root: HTMLElement, sim: Sim, selected: () => number | null) {
    this.sim = sim;
    this.selected = selected;
    this.input.type = 'text';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    this.input.placeholder = 'type, or pick a word…';
    const line = el('div', 'voice-line');
    line.append(this.to, this.chips, this.input);
    const keys = el('div', 'voice-keys', 'Tab takes a word · Enter says it · Backspace takes one back · ↑ earlier sentences · click the world to put it in · Esc closes');
    this.box.append(this.list, line, this.hint, keys);
    this.box.hidden = true;
    this.box.addEventListener('contextmenu', (event) => event.preventDefault());
    this.input.addEventListener('input', () => this.typed());
    this.input.addEventListener('keydown', (event) => this.key(event));
    // A click anywhere on the bar keeps the typing going.
    this.box.addEventListener('pointerup', () => this.input.focus());
    root.append(this.box);
  }

  get isOpen(): boolean {
    return !this.box.hidden;
  }

  /** Opens the bar for the person picked. Without one there is nobody to speak to. */
  open(): boolean {
    if (this.selected() === null) return false;
    this.box.hidden = false;
    this.historyAt = -1;
    this.refresh();
    this.input.focus();
    return true;
  }

  close(): void {
    this.box.hidden = true;
    this.tokens = [];
    this.input.value = '';
    this.input.blur();
  }

  /** Something in the world was clicked: it goes into the sentence if it can come next. Returns whether it did. */
  insert(click: WorldClick): boolean {
    const c = this.who();
    if (!c) return false;
    const tries: VoiceToken[] = [];
    if (click.character !== null) tries.push({ t: 'person', id: click.character });
    if (click.object) tries.push({ t: 'object', index: click.object.index });
    if (click.room !== null) tries.push({ t: 'room', id: click.room });
    for (const token of tries) {
      if (!accepts(this.sim, c, this.tokens, token)) continue;
      this.tokens.push(token);
      this.input.value = '';
      this.refresh();
      this.input.focus();
      return true;
    }
    this.input.focus();
    return false;
  }

  /** Called every frame: follows the person picked, and what can be said as the house changes. */
  update(now = performance.now()): void {
    if (!this.isOpen) return;
    const picked = this.selected();
    if (picked === null) {
      this.close();
      return;
    }
    if (picked !== this.listener || now - this.refreshedAt >= REFRESH_MS) this.refresh(now);
  }

  private who() {
    const id = this.selected();
    return id === null ? undefined : this.sim.characters[id];
  }

  private refresh(now = performance.now()): void {
    this.refreshedAt = now;
    const c = this.who();
    if (!c) return;
    if (c.id !== this.listener) {
      // Someone else is listening now: what was begun may not be sayable to them.
      this.listener = c.id;
      this.marked = 0;
    }
    let found = suggest(this.sim, c, this.tokens, this.input.value);
    if (this.tokens.length > 0 && !found.complete && found.options.length === 0 && suggest(this.sim, c, this.tokens).options.length === 0) {
      this.tokens = [];
      found = suggest(this.sim, c, this.tokens, this.input.value);
    }
    this.options = found.options;
    this.complete = found.complete;
    if (this.marked >= this.options.length) this.marked = 0;
    this.draw(c.name);
  }

  private draw(name: string): void {
    const c = this.who();
    if (!c) return;
    const sim = this.sim;
    setText(this.to, `To ${name}:`);
    const chipsKey = this.tokens.map((t) => `${chipIcon(sim, t)}${chipText(sim, t)}`).join('|');
    if (chipsKey !== this.lastChips) {
      this.lastChips = chipsKey;
      this.chips.replaceChildren(
        ...this.tokens.map((token) => {
          const chip = el('span', token.t === 'w' ? 'voice-chip' : 'voice-chip thing');
          const icon = chipIcon(sim, token);
          if (icon) chip.append(el('span', 'chip-icon', icon));
          chip.append(el('span', '', chipText(sim, token)));
          return chip;
        }),
      );
    }

    // The window of suggestions keeps the marked one in sight.
    const first = Math.max(0, Math.min(this.marked - SHOWN + 1, this.options.length - SHOWN));
    const shown = this.options.slice(first, first + SHOWN);
    const listKey = `${first}:${this.marked}:${this.options.length}:${shown.map((o) => `${o.icon}${o.label}${o.ends ? '.' : ''}`).join('|')}`;
    if (listKey !== this.lastList) {
      this.lastList = listKey;
      const rows: HTMLElement[] = shown.map((option, i) => {
        const row = el('button', first + i === this.marked ? 'voice-option marked' : 'voice-option');
        if (option.icon) row.append(el('span', 'chip-icon', option.icon));
        row.append(el('span', '', option.label));
        if (option.ends) row.append(el('span', 'voice-end', '⏎'));
        row.addEventListener('click', () => this.take(option));
        return row;
      });
      if (this.options.length > first + SHOWN) rows.push(el('span', 'voice-more', `… ${this.options.length - first - SHOWN} more: type to narrow`));
      if (rows.length === 0 && !this.complete) rows.push(el('span', 'voice-more', 'Nothing fits. Take a letter back.'));
      this.list.replaceChildren(...rows);
    }

    const kind = kindOf(sim, c, this.tokens);
    let hint: string;
    if (this.complete) hint = `${sentence(sim, this.tokens, kind)}  →  ${preview(sim, c, this.tokens)}  (Enter)`;
    else if (this.tokens.length === 0) hint = 'Start with a verb to command, a thing or a person to tell, a question word to ask, or "If" to promise.';
    else hint = kind ? KIND_HINT[kind] : 'Go on…';
    setText(this.hint, hint);
    this.hint.classList.toggle('ready', this.complete);
  }

  private typed(): void {
    this.marked = 0;
    this.historyAt = -1;
    const value = this.input.value;
    // A word typed out in full, and a space after it: taken, if it is the only way to read it.
    if (/\s$/.test(value) && value.trim() !== '') {
      const c = this.who();
      const text = value.trim().toLowerCase();
      const exact = c ? suggest(this.sim, c, this.tokens, text).options.filter((o) => o.label.toLowerCase() === text || o.label.toLowerCase() === `the ${text}`) : [];
      if (exact.length === 1) {
        this.take(exact[0]!);
        return;
      }
    }
    this.refresh();
  }

  private take(option: Suggestion): void {
    this.tokens.push(...option.tokens);
    this.input.value = '';
    this.marked = 0;
    this.refresh();
    this.input.focus();
  }

  private send(): void {
    const c = this.who();
    if (!c || !this.complete) return;
    this.sim.enqueue({ type: 'say', character: c.id, words: [...this.tokens] });
    this.history.push([...this.tokens]);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.historyAt = -1;
    this.tokens = [];
    this.input.value = '';
    this.refresh();
  }

  private recall(step: -1 | 1): void {
    if (this.history.length === 0) return;
    const at = this.historyAt < 0 ? (step < 0 ? this.history.length - 1 : -1) : this.historyAt + step;
    if (at < 0 || at >= this.history.length) {
      this.historyAt = -1;
      this.tokens = [];
    } else {
      this.historyAt = at;
      this.tokens = [...this.history[at]!];
    }
    this.input.value = '';
    this.refresh();
  }

  private key(event: KeyboardEvent): void {
    // Nothing typed here reaches the game's own keys.
    event.stopPropagation();
    const empty = this.input.value === '';
    switch (event.key) {
      case 'Escape':
        this.close();
        break;
      case 'Tab':
        if (this.options[this.marked]) this.take(this.options[this.marked]!);
        break;
      case 'Enter':
        // With letters typed, Enter takes the marked word; on a whole sentence, it says it.
        if (!empty && this.options[this.marked]) this.take(this.options[this.marked]!);
        else if (this.complete) this.send();
        else if (this.options.length === 1) this.take(this.options[0]!);
        break;
      case 'ArrowDown':
        if (this.historyAt >= 0) this.recall(1);
        else if (this.options.length > 0) {
          this.marked = (this.marked + 1) % this.options.length;
          this.draw(this.who()?.name ?? '');
        }
        break;
      case 'ArrowUp':
        if ((empty && this.tokens.length === 0) || this.historyAt >= 0) this.recall(-1);
        else if (this.options.length > 0) {
          this.marked = (this.marked + this.options.length - 1) % this.options.length;
          this.draw(this.who()?.name ?? '');
        }
        break;
      case 'Backspace':
        if (!empty || this.tokens.length === 0) return;
        this.tokens.pop();
        this.historyAt = -1;
        this.refresh();
        break;
      default:
        return;
    }
    event.preventDefault();
  }
}

/**
 * Characters turning to the Voice (section 9.9): each appeal with what can be
 * answered, true or not. Not answering is a choice too, and costs a little Trust.
 */
export class Appeals {
  private readonly box = el('div', 'appeals');
  private readonly sim: Sim;
  private readonly onPick: (id: number) => void;
  private last = '';

  constructor(root: HTMLElement, sim: Sim, onPick: (id: number) => void) {
    this.sim = sim;
    this.onPick = onPick;
    root.append(this.box);
  }

  update(): void {
    const sim = this.sim;
    const key = sim.appeals.map((a) => `${a.id}:${Math.ceil((a.until - sim.tick) / 200)}`).join('|');
    if (key === this.last) return;
    this.last = key;
    this.box.replaceChildren(
      ...sim.appeals.map((appeal) => {
        const c = sim.characters[appeal.from]!;
        const card = el('div', 'appeal panel');
        const who = el('button', 'appeal-who', `${c.name} asks:`);
        who.addEventListener('click', () => this.onPick(c.id));
        const left = el('div', 'bar appeal-time');
        const fill = el('div', 'fill');
        fill.style.width = `${Math.max(0, Math.min(100, ((appeal.until - sim.tick) / (appeal.until - appeal.asked)) * 100))}%`;
        left.append(fill);
        const answers = el('div', 'appeal-answers');
        appealChoices(sim, appeal).forEach((label, choice) => {
          const button = el('button', 'appeal-answer', label);
          button.addEventListener('click', () => sim.enqueue({ type: 'answer', appeal: appeal.id, choice }));
          answers.append(button);
        });
        card.append(who, el('div', 'appeal-text', `“${appeal.text}”`), answers, left);
        return card;
      }),
    );
  }
}
