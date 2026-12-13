import type { Sim } from '../sim/sim.ts';
import { button, css, el, setText } from './dom.ts';
import { HINTS, challengeRows, type Alert } from './life.ts';
import type { Prefs, Slot } from './store.ts';

/** How long an alert stays up, in real seconds, and how many may be up at once. */
const ALERT_SECONDS = 9;
const MOST_ALERTS = 4;
/** The album keeps this many pictures; the oldest make room. */
const MOST_PHOTOS = 36;

interface Card {
  box: HTMLElement;
  left: number;
}

/**
 * Alerts (docs/design.md section 2): a card for each big thing that happens,
 * and for anything about someone the player has marked. A click shows who it
 * is about. They only read the simulation.
 */
export class Toasts {
  private readonly box = el('div', 'toasts');
  private readonly cards: Card[] = [];
  private readonly onPick: (id: number) => void;
  private readonly colour: (id: number) => string;

  constructor(root: HTMLElement, sim: Sim, onPick: (id: number) => void) {
    this.onPick = onPick;
    this.colour = (id) => css(sim.characters[id]?.color ?? 0xffffff);
    root.append(this.box);
  }

  push(alert: Alert): void {
    const card = el('button', alert.big ? 'toast panel big' : 'toast panel');
    card.style.setProperty('--who', this.colour(alert.character));
    card.append(el('span', 'toast-icon', alert.icon), el('span', 'toast-text', alert.text));
    card.title = 'Show who it is about';
    card.addEventListener('click', () => {
      this.onPick(alert.character);
      this.drop(card);
    });
    this.add(card, ALERT_SECONDS);
  }

  /** A card that offers something: it stays until it is taken or waved away. */
  offer(text: string, label: string, run: () => void): void {
    const card = el('div', 'toast panel offer');
    const dismiss = el('button', 'close', '✕');
    dismiss.title = 'No, thank you';
    dismiss.addEventListener('click', () => this.drop(card));
    card.append(
      el('span', 'toast-text', text),
      button(label, '', () => {
        this.drop(card);
        run();
      }),
      dismiss,
    );
    this.add(card, Infinity);
  }

  private add(box: HTMLElement, seconds: number): void {
    this.cards.push({ box, left: seconds });
    this.box.append(box);
    // The oldest passing ones make room.
    const passing = this.cards.filter((c) => c.left !== Infinity);
    if (passing.length > MOST_ALERTS) this.drop(passing[0]!.box);
  }

  private drop(box: HTMLElement): void {
    const i = this.cards.findIndex((c) => c.box === box);
    if (i >= 0) this.cards.splice(i, 1);
    box.remove();
  }

  update(dtSeconds: number): void {
    for (const card of [...this.cards]) {
      card.left -= dtSeconds;
      if (card.left <= 0) this.drop(card.box);
    }
  }
}

/** The first minutes (section 2): one hint at a time, each when the one before is done. */
export class Hints {
  private readonly box = el('div', 'hint-card panel');
  private readonly title = el('b', '');
  private readonly text = el('span', '');
  private readonly step = el('span', 'hint-step');
  private shown: number | null = null;

  constructor(root: HTMLElement, onDismiss: () => void) {
    const close = el('button', 'close', '✕');
    close.title = 'No more hints';
    close.addEventListener('click', onDismiss);
    const words = el('div', 'hint-words');
    words.append(this.title, this.text);
    this.box.append(this.step, words, close);
    this.box.hidden = true;
    root.append(this.box);
  }

  show(index: number | null): void {
    if (index === this.shown) return;
    this.shown = index;
    const hint = index === null ? undefined : HINTS[index];
    this.box.hidden = !hint;
    if (!hint) return;
    setText(this.step, `${index! + 1}/${HINTS.length}`);
    setText(this.title, `${hint.title}. `);
    setText(this.text, hint.text);
  }
}

export interface Photo {
  url: string;
  caption: string;
  character: number;
}

/** What the settings panel can do that is not its own business. */
export interface DrawerActions {
  prefs: Prefs;
  /** A setting was changed: keep it. */
  prefsChanged(): void;
  /** One of the panels has opened: whatever else is in its place makes room. */
  opened(): void;
  takePhoto(): void;
  /** Saves now; returns what to tell the player. */
  save(): string;
  /** When the game kept in a place is from, or null. */
  saved(slot: Slot): string | null;
  load(slot: Slot): void;
  newGame(): void;
  editFamily(): void;
  pick(id: number): void;
}

type DrawerName = 'goals' | 'album' | 'settings';

/**
 * The panels that open from the top bar: the challenge cards, the photo
 * album and the settings (docs/design.md sections 2 and 12). One is open at
 * a time. They read the simulation; the Director's slider is the one thing
 * that goes back to it, as a command.
 */
export class Drawers {
  private readonly boxes = new Map<DrawerName, HTMLElement>();
  private readonly bodies = new Map<DrawerName, HTMLElement>();
  readonly buttons = new Map<DrawerName, HTMLButtonElement>();
  private readonly photos: Photo[] = [];
  private readonly sim: Sim;
  private readonly actions: DrawerActions;
  private readonly slider = el('input', 'slider');
  private readonly note = el('div', 'drawer-note');
  private readonly loadButtons = new Map<Slot, HTMLButtonElement>();
  private goalsKey = '';
  private albumKey = '';
  private open: DrawerName | null = null;
  private refreshedAt = -Infinity;

  constructor(root: HTMLElement, sim: Sim, actions: DrawerActions) {
    this.sim = sim;
    this.actions = actions;
    const titles: Record<DrawerName, [string, string, string]> = {
      goals: ['🏆 Goals', 'Challenges for those who want a target (G)', 'Challenges'],
      album: ['📷 Album', 'The family album (B). P takes a picture', 'The album'],
      settings: ['⚙️', 'Settings, saving and the family editor', 'Settings'],
    };
    for (const name of ['goals', 'album', 'settings'] as const) {
      const [label, title, heading] = titles[name];
      const box = el('div', `drawer panel drawer-${name}`);
      const head = el('div', 'chronicle-head');
      const close = el('button', 'close', '✕');
      close.title = 'Close (Esc)';
      close.addEventListener('click', () => this.toggle(name));
      head.append(el('div', 'chronicle-title', heading), close);
      const body = el('div', 'drawer-body');
      box.append(head, body);
      box.hidden = true;
      root.append(box);
      this.boxes.set(name, box);
      this.bodies.set(name, body);
      this.buttons.set(name, button(label, title, () => this.toggle(name)));
    }
    this.buildSettings();
  }

  get isOpen(): boolean {
    return this.open !== null;
  }

  toggle(name: DrawerName): void {
    this.open = this.open === name ? null : name;
    if (this.open !== null) this.actions.opened();
    this.refreshedAt = -Infinity;
    this.sync();
  }

  close(): void {
    this.open = null;
    this.sync();
  }

  private sync(): void {
    for (const [name, box] of this.boxes) box.hidden = name !== this.open;
    for (const [name, b] of this.buttons) b.classList.toggle('on', name === this.open);
    if (this.open === 'settings') this.showSettings();
  }

  addPhoto(photo: Photo): void {
    this.photos.push(photo);
    if (this.photos.length > MOST_PHOTOS) this.photos.shift();
  }

  private check(label: string, title: string, key: 'hints' | 'alerts' | 'autoPhoto' | 'autosave'): HTMLElement {
    const row = el('label', 'setting');
    row.title = title;
    const box = el('input', '');
    box.type = 'checkbox';
    box.checked = this.actions.prefs[key];
    box.addEventListener('change', () => {
      this.actions.prefs[key] = box.checked;
      this.actions.prefsChanged();
    });
    row.append(box, el('span', '', label));
    return row;
  }

  private buildSettings(): void {
    const body = this.bodies.get('settings')!;
    const actions = this.actions;
    // The Director (section 12): how often life is stirred up.
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.max = '100';
    this.slider.step = '5';
    this.slider.title = 'How often something happens by itself when life has been quiet, and how easily trouble starts';
    this.slider.addEventListener('input', () => this.sim.enqueue({ type: 'set-director', level: Number(this.slider.value) / 100 }));
    const director = el('div', 'setting-slider');
    const ends = el('div', 'slider-ends');
    ends.append(el('span', '', 'calm'), el('span', '', 'chaotic'));
    director.append(el('div', 'drawer-label', 'The Director'), this.slider, ends);

    const saving = el('div', 'drawer-buttons');
    saving.append(button('💾 Save', 'Keep the game as it is now', () => this.say(actions.save())));
    for (const [slot, label] of [['save', 'Load'], ['autosave', 'Load this morning']] as const) {
      const b = button(label, '', () => actions.load(slot));
      this.loadButtons.set(slot, b);
      saving.append(b);
    }
    const family = el('div', 'drawer-buttons');
    family.append(
      button('🧬 Edit the family…', 'Names, looks, attributes, personality, quirks, hobbies and humour: for a new game', () => actions.editFamily()),
      button('🌅 New game', 'Monday morning again, with the same family and different luck', () => actions.newGame()),
    );
    body.append(
      director,
      el('div', 'drawer-label', 'On screen'),
      this.check('Hints for the first minutes', 'Three hints, one at a time', 'hints'),
      this.check('Alerts', 'A card for the big things, and for anything about someone marked with a heart or a thumbs-down', 'alerts'),
      this.check('Pictures of the big moments', 'The game takes a picture for the album when something worth one happens on the floor in view', 'autoPhoto'),
      el('div', 'drawer-label', 'The game'),
      this.check('Save every morning', 'At six each morning the game is kept, in a place of its own', 'autosave'),
      saving,
      family,
      this.note,
    );
  }

  private say(text: string): void {
    setText(this.note, text);
    this.showSettings();
  }

  private showSettings(): void {
    const value = String(Math.round(this.sim.family.director * 100));
    if (this.slider.value !== value) this.slider.value = value;
    this.slider.disabled = this.sim.life === null;
    for (const [slot, b] of this.loadButtons) {
      const when = this.actions.saved(slot);
      b.disabled = when === null;
      b.title = when ? `Go back to ${when}. The game as it is now is lost unless it is saved.` : 'Nothing kept yet';
    }
  }

  /** Called every frame; rebuilds what is open only when it has changed, and not too often. */
  update(now = performance.now()): void {
    if (this.open === null || now - this.refreshedAt < 400) return;
    this.refreshedAt = now;
    if (this.open === 'goals') this.showGoals();
    else if (this.open === 'album') this.showAlbum();
    else this.showSettings();
  }

  private showGoals(): void {
    const rows = challengeRows(this.sim);
    const key = rows.map((r) => `${r.text}:${r.met ?? ''}`).join('|');
    if (key === this.goalsKey) return;
    this.goalsKey = key;
    const nodes: HTMLElement[] = [el('div', 'drawer-intro', 'Nothing is won or lost here. These are for when you want something to aim at.')];
    for (const row of rows) {
      const card = el('div', row.met ? 'goal met' : 'goal');
      card.append(el('div', 'goal-title', `${row.met ? '✅' : '⬜'} ${row.title}`), el('div', 'goal-text', row.text));
      if (row.met) card.append(el('div', 'goal-when', `Done on ${row.met}.`));
      nodes.push(card);
    }
    this.bodies.get('goals')!.replaceChildren(...nodes);
  }

  private showAlbum(): void {
    const key = `${this.photos.length}:${this.photos[this.photos.length - 1]?.caption ?? ''}`;
    if (key === this.albumKey) return;
    this.albumKey = key;
    const nodes: HTMLElement[] = [button('📷 Take a picture', 'Of the view as it is now (P)', () => this.actions.takePhoto())];
    if (this.photos.length === 0) nodes.push(el('div', 'drawer-intro', 'No pictures yet. The game takes one at the big moments, and you can take your own. The album is kept as long as the page is open.'));
    // Newest first.
    for (const photo of [...this.photos].reverse()) {
      const figure = el('figure', 'photo');
      const image = el('img', '');
      image.src = photo.url;
      image.alt = photo.caption;
      image.title = 'Click to see it larger';
      image.addEventListener('click', () => figure.classList.toggle('large'));
      const caption = el('figcaption', '', photo.caption);
      caption.title = 'Show who it is about';
      caption.addEventListener('click', () => this.actions.pick(photo.character));
      figure.append(image, caption);
      nodes.push(figure);
    }
    this.bodies.get('album')!.replaceChildren(...nodes);
  }
}
