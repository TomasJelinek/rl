import { HAIR_STYLES, HUMOUR_STYLES, MOST_QUIRKS, QUIRKS, editsOf, nameProblem, tidyName, type PersonEdit } from '../data/custom.ts';
import type { PersonDef } from '../sim/agent/character.ts';
import { button, css, el, setText } from './dom.ts';

const QUIRK_LABELS: Record<string, string> = {
  'night-owl': 'Night owl',
  glutton: 'Glutton',
  prankster: 'Prankster',
  abrasive: 'Sharp-tongued',
  'grudge-holder': 'Holds grudges',
  daredevil: 'Daredevil',
  snorer: 'Snorer',
};

const HUMOUR_LABELS: Record<string, string> = {
  silly: 'Silly',
  teasing: 'Teasing',
  sarcastic: 'Sarcastic',
  dry: 'Dry',
  pranks: 'Pranks',
  'self-mocking': 'Laughs at themself',
  mean: 'Mean',
  dad: 'Dad jokes',
};

function label(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/([A-Z])/g, ' $1');
}

function hex(color: number): number {
  return color & 0xffffff;
}

/**
 * The family editor (docs/design.md section 11): the four people of the
 * house with names, looks, attributes, personalities, quirks, hobbies and
 * humour of the player's choosing. It changes nothing in the game that is
 * running; what it hands back is the family for a new one.
 */
export class FamilyEditor {
  private readonly veil = el('div', 'editor-veil');
  private readonly box = el('div', 'editor panel');
  private readonly tabs = el('div', 'tabs');
  private readonly form = el('div', 'editor-form');
  private readonly problem = el('div', 'editor-problem');
  private readonly base: readonly PersonDef[];
  private readonly hobbies: readonly string[];
  private readonly onStart: (edits: PersonEdit[] | null) => void;
  private edits: PersonEdit[] = [];
  private who = 0;

  /** `base` is the family the game came with; `onStart` is given the edited one, or null for the family as it came. */
  constructor(root: HTMLElement, base: readonly PersonDef[], hobbies: readonly string[], onStart: (edits: PersonEdit[] | null) => void) {
    this.base = base;
    this.hobbies = hobbies;
    this.onStart = onStart;
    const head = el('div', 'chronicle-head');
    const close = el('button', 'close', '✕');
    close.title = 'Close without changing anything (Esc)';
    close.addEventListener('click', () => this.close());
    head.append(el('div', 'chronicle-title', 'The family'), close);
    const foot = el('div', 'editor-foot');
    foot.append(
      button('🌅 Start a new game with this family', 'The game that is running is lost unless it was saved', () => this.start()),
      button('↺ As they came', 'Back to the family the game came with', () => {
        this.edits = editsOf(this.base);
        this.show();
      }),
      this.problem,
    );
    this.box.append(head, el('div', 'drawer-intro', 'Who they are to each other, where they work and what they own stays as it is. Everything else is yours to change.'), this.tabs, this.form, foot);
    this.veil.append(this.box);
    this.veil.hidden = true;
    // A click beside the panel closes it, like any other.
    this.veil.addEventListener('pointerdown', (event) => {
      if (event.target === this.veil) this.close();
    });
    root.append(this.veil);
  }

  get isOpen(): boolean {
    return !this.veil.hidden;
  }

  /** Opens on the family as it is now. */
  open(current: readonly PersonEdit[]): void {
    this.edits = current.map((e) => ({ ...e, attributes: { ...e.attributes }, personality: { ...e.personality }, quirks: [...e.quirks], hobbies: { ...e.hobbies } }));
    this.who = 0;
    this.veil.hidden = false;
    this.show();
  }

  close(): void {
    this.veil.hidden = true;
  }

  private start(): void {
    const problem = nameProblem(this.edits.map((e) => e.name));
    setText(this.problem, problem ?? '');
    if (problem) return;
    const same = JSON.stringify(this.edits) === JSON.stringify(editsOf(this.base));
    this.onStart(same ? null : this.edits);
  }

  private show(): void {
    setText(this.problem, '');
    this.tabs.replaceChildren(
      ...this.edits.map((e, i) => {
        const tab = el('button', i === this.who ? 'tab on' : 'tab', e.name || '…');
        tab.style.setProperty('--who', css(hex(e.shirt)));
        tab.addEventListener('click', () => {
          this.who = i;
          this.show();
        });
        return tab;
      }),
    );
    const e = this.edits[this.who]!;
    const from = this.base[this.who]!;

    const name = el('input', 'editor-name');
    name.type = 'text';
    name.maxLength = 10;
    name.value = e.name;
    name.addEventListener('input', () => {
      e.name = tidyName(name.value);
      const tab = this.tabs.children[this.who];
      if (tab) tab.textContent = e.name || '…';
    });
    name.addEventListener('blur', () => (name.value = e.name));

    const colour = (text: string, key: 'shirt' | 'trousers' | 'hair' | 'skin'): HTMLElement => {
      const row = el('label', 'editor-colour');
      const input = el('input', '');
      input.type = 'color';
      input.value = css(hex(e[key]));
      input.addEventListener('input', () => {
        e[key] = parseInt(input.value.slice(1), 16);
        if (key === 'shirt') (this.tabs.children[this.who] as HTMLElement | undefined)?.style.setProperty('--who', input.value);
      });
      row.append(input, el('span', '', text));
      return row;
    };
    const hair = el('select', '');
    for (const style of HAIR_STYLES) {
      const option = el('option', '', label(style));
      option.value = style;
      hair.append(option);
    }
    hair.value = e.hairStyle ?? from.look.hairStyle ?? HAIR_STYLES[0]!;
    hair.addEventListener('change', () => (e.hairStyle = hair.value as PersonEdit['hairStyle']));
    const looks = el('div', 'editor-row');
    const hairRow = el('label', 'editor-colour');
    hairRow.append(hair, el('span', '', 'Hair style'));
    looks.append(colour('Shirt', 'shirt'), colour('Trousers', 'trousers'), colour('Hair', 'hair'), colour('Skin', 'skin'), hairRow);

    const slider = (text: string, value: number, low: number, high: number, set: (value: number) => void): HTMLElement => {
      const row = el('label', 'editor-slider');
      const input = el('input', '');
      const shown = el('span', 'editor-value', String(value));
      input.type = 'range';
      input.min = String(low);
      input.max = String(high);
      input.step = high > 10 ? '5' : '1';
      input.value = String(value);
      input.addEventListener('input', () => {
        set(Number(input.value));
        setText(shown, input.value);
      });
      row.append(el('span', 'editor-key', text), input, shown);
      return row;
    };
    const attributes = el('div', 'editor-grid');
    for (const key of Object.keys(e.attributes) as (keyof PersonEdit['attributes'])[]) attributes.append(slider(label(key), e.attributes[key], 1, 10, (v) => (e.attributes[key] = v)));
    const personality = el('div', 'editor-grid');
    for (const key of Object.keys(e.personality) as (keyof PersonEdit['personality'])[]) personality.append(slider(label(key), e.personality[key], 0, 100, (v) => (e.personality[key] = v)));
    const hobbies = el('div', 'editor-grid');
    for (const hobby of this.hobbies) {
      hobbies.append(
        slider(label(hobby), e.hobbies[hobby] ?? 0, 0, 100, (v) => {
          if (v > 0) e.hobbies[hobby] = v;
          else delete e.hobbies[hobby];
        }),
      );
    }

    const quirks = el('div', 'editor-row');
    const boxes: HTMLInputElement[] = [];
    const limit = (): void => boxes.forEach((b) => (b.disabled = !b.checked && e.quirks.length >= MOST_QUIRKS));
    for (const quirk of QUIRKS) {
      const row = el('label', 'setting');
      const box = el('input', '');
      box.type = 'checkbox';
      box.checked = e.quirks.includes(quirk);
      box.addEventListener('change', () => {
        e.quirks = QUIRKS.filter((q) => (q === quirk ? box.checked : e.quirks.includes(q)));
        limit();
      });
      boxes.push(box);
      row.append(box, el('span', '', QUIRK_LABELS[quirk] ?? quirk));
      quirks.append(row);
    }
    limit();

    const humour = el('select', '');
    for (const style of HUMOUR_STYLES) {
      const option = el('option', '', HUMOUR_LABELS[style] ?? style);
      option.value = style;
      humour.append(option);
    }
    humour.value = e.humour;
    humour.addEventListener('change', () => (e.humour = humour.value as PersonEdit['humour']));

    const part = (title: string, ...content: HTMLElement[]): HTMLElement => {
      const box = el('div', 'editor-part');
      box.append(el('div', 'drawer-label', title), ...content);
      return box;
    };
    const about = el('div', 'editor-about', `${from.age} years old · ${from.job.toLowerCase()}`);
    const nameRow = el('div', 'editor-row');
    nameRow.append(name, about);
    this.form.replaceChildren(
      part('Name', nameRow),
      part('Looks', looks),
      part('Attributes (1 to 10)', attributes),
      part('Personality (0 to 100)', personality),
      part(`Quirks (up to ${MOST_QUIRKS})`, quirks),
      part('Hobbies: how much they enjoy each (0 leaves them cold)', hobbies),
      part('Humour', humour),
    );
  }
}
