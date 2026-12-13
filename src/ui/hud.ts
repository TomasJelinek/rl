import type { GameView } from '../render/view.ts';
import { describe } from '../sim/agent/life.ts';
import { formatDate } from '../sim/core/calendar.ts';
import { SPEEDS, type Speed, type Ticker } from '../sim/core/ticker.ts';
import type { EventKind, Sim } from '../sim/sim.ts';
import { CHRONICLE_ICONS } from './chronicle.ts';
import { button, css, el, setText } from './dom.ts';
import { houseBadges, listOrder, moneyLine, type Mark } from './life.ts';
import { faceOf, stressWord } from './words.ts';

const SPEED_LABELS: Record<Speed, string> = { 0: 'Pause', 1: '1x', 5: '5x', 30: '30x' };
/** Events worth a line on screen when they happen, besides everything the Chronicle keeps. */
const NEWS: ReadonlySet<EventKind> = new Set<EventKind>(['refused', 'no-route', 'cleaned', 'grumbled']);
/** How long a piece of news stays up, in real seconds, and how long before the next may replace it. */
const NEWS_SECONDS = 7;
const NEWS_HOLD = 1.2;
/** The people strip is brought up to date this often, in real seconds: fast enough to follow, slow enough to read at 30x. */
const STRIP_SECONDS = 0.25;

/** What the HUD's buttons do that is not the HUD's own business. */
export interface HudActions {
  /** Pick a person and bring them into view. */
  pick(id: number): void;
  toggleChronicle(): void;
  chronicleOpen(): boolean;
  /** Hearts and thumbs-down, by character: favourites come first in the strip. */
  marks(): Readonly<Record<number, Mark>>;
}

interface Chip {
  box: HTMLButtonElement;
  mark: HTMLElement;
  face: HTMLElement;
  doing: HTMLElement;
  stress: HTMLElement;
}

/**
 * The HTML laid over the 3D view: top bar, people strip, floor switcher,
 * camera buttons, status line and tooltip. It reads the simulation and never
 * changes it.
 */
export class Hud {
  /** Whether the night runs fast while everyone is asleep (docs/design.md section 2). */
  fastNight = true;
  /** Whether speech is heard as blips (M). */
  voices = true;

  private readonly date = el('div', 'date');
  private readonly population = el('b', '');
  private readonly night = el('div', 'night', '💤 Fast night');
  private readonly money = el('div', 'stat money');
  private readonly badges = el('div', 'house-badges');
  /** Room in the top bar for buttons that open other panels. */
  private readonly tools = el('div', 'buttons tools');
  private badgeKey = '';
  private readonly speedButtons = new Map<Speed, HTMLButtonElement>();
  private readonly levelButtons = new Map<number, { box: HTMLButtonElement; dots: HTMLElement }>();
  private readonly chips: Chip[] = [];
  private readonly nightButton: HTMLButtonElement;
  private readonly pathButton: HTMLButtonElement;
  private readonly voiceButton: HTMLButtonElement;
  private readonly followButton: HTMLButtonElement;
  private readonly peekButton: HTMLButtonElement;
  private readonly chronicleButton: HTMLButtonElement;
  private readonly now = el('div', 'now');
  private readonly news = el('div', 'news');
  private readonly tooltip = el('div', 'tooltip panel');
  private seenEvents = 0;
  private newsLeft = 0;
  private newsAge = Infinity;
  private waitingNews: string | null = null;
  private stripAge = Infinity;
  private whereKey = '';
  private readonly sim: Sim;
  private readonly view: GameView;
  private readonly ticker: Ticker;
  private readonly actions: HudActions;

  constructor(root: HTMLElement, sim: Sim, view: GameView, ticker: Ticker, actions: HudActions) {
    this.sim = sim;
    this.view = view;
    this.ticker = ticker;
    this.actions = actions;

    // --- Top bar: date, speed, summary numbers.
    const top = el('div', 'topbar panel');
    const speeds = el('div', 'buttons');
    for (const speed of SPEEDS) {
      const b = button(SPEED_LABELS[speed], speed === 0 ? 'Pause (Space)' : `Speed ${speed}x (slower and faster: , and .)`, () => {
        ticker.speed = speed;
      });
      this.speedButtons.set(speed, b);
      speeds.append(b);
    }
    this.night.hidden = true;
    const stat = el('div', 'stat population', 'Population ');
    stat.append(this.population);
    this.chronicleButton = button('📜 Chronicle', 'The story so far (C)', () => actions.toggleChronicle());
    this.money.title = 'Everything the family has: the bank, and every pocket and jar';
    this.addTools(this.chronicleButton);
    top.append(this.date, speeds, this.night, this.badges, el('div', 'spacer'), this.tools, this.money, stat);

    // --- The people strip: everyone at a glance, each in their own colour (section 4.11).
    const people = el('div', 'people');
    sim.characters.forEach((c, i) => {
      const box = el('button', 'person');
      box.style.setProperty('--who', css(c.color));
      box.title = `Show ${c.name} (${i + 1})`;
      const face = el('span', 'person-face');
      const text = el('span', 'person-text');
      const doing = el('span', 'person-doing');
      const name = el('span', 'person-name', c.name);
      const mark = el('span', 'person-mark');
      name.append(mark);
      text.append(name, doing);
      const meter = el('span', 'person-stress');
      const stress = el('span', 'fill');
      meter.append(stress);
      box.append(face, text, meter);
      box.addEventListener('click', () => actions.pick(c.id));
      this.chips.push({ box, mark, face, doing, stress });
      people.append(box);
    });

    // --- Floor switcher and camera.
    const side = el('div', 'side panel');
    const floors = el('div', 'group');
    floors.append(el('div', 'label', 'Floor'));
    for (const level of [...sim.world.levels].reverse()) {
      const box = button(sim.world.levelName(level), 'Show this floor (PgUp / PgDn)', () => view.setLevel(level));
      box.classList.add('floor');
      // A dot for everyone who is on this floor.
      const dots = el('span', 'floor-dots');
      box.append(dots);
      this.levelButtons.set(level, { box, dots });
      floors.append(box);
    }
    this.peekButton = button('⇣ Peek below', 'See through to the floor below (X: hold, or tap to keep)', () => {
      view.peek = !view.peek;
    });
    floors.append(this.peekButton);
    const camera = el('div', 'group');
    camera.append(el('div', 'label', 'Camera'));
    const turn = el('div', 'row');
    turn.append(
      button('⟲', 'Turn left (Q)', () => view.rotate(-1)),
      button('⟳', 'Turn right (E)', () => view.rotate(1)),
    );
    const zoom = el('div', 'row');
    zoom.append(
      button('−', 'Zoom out (mouse wheel)', () => view.zoomBy(1.2)),
      button('+', 'Zoom in (mouse wheel)', () => view.zoomBy(1 / 1.2)),
    );
    camera.append(turn, zoom);
    const options = el('div', 'group');
    options.append(el('div', 'label', 'Options'));
    this.followButton = button('Follow', 'Keep the picked person and their floor in view (F)', () => {
      view.follow = !view.follow;
    });
    this.nightButton = button('Fast night', 'Run the hours fast while everyone is asleep or out (N)', () => {
      this.fastNight = !this.fastNight;
    });
    this.pathButton = button('Route', 'Show the route being walked (O)', () => {
      view.showPaths = !view.showPaths;
    });
    this.voiceButton = button('Voices', 'Hear a few blips when someone speaks (M)', () => {
      this.voices = !this.voices;
    });
    options.append(this.followButton, this.nightButton, this.pathButton, this.voiceButton);
    side.append(floors, camera, options);

    // --- Status line.
    const status = el('div', 'status panel');
    this.news.hidden = true;
    status.append(
      this.news,
      this.now,
      el('div', 'hint', 'Click a person · Enter to speak as the Voice · right-click a thing or another person to give an order · Q/E turn · wheel zoom · X peek below'),
    );

    this.tooltip.hidden = true;
    root.append(top, people, side, status, this.tooltip);
  }

  showTooltip(text: string | null, clientX = 0, clientY = 0): void {
    if (!text) {
      this.tooltip.hidden = true;
      return;
    }
    this.tooltip.hidden = false;
    setText(this.tooltip, text);
    this.tooltip.style.left = `${clientX}px`;
    this.tooltip.style.top = `${clientY}px`;
  }

  /** Buttons for the right of the top bar: "📜 Chronicle" is its icon alone where the page is narrow. */
  addTools(...buttons: HTMLButtonElement[]): void {
    for (const b of buttons) {
      const [icon = '', ...words] = (b.textContent ?? '').split(' ');
      b.replaceChildren(el('span', 'tool-icon', icon), el('span', 'tool-label', words.length > 0 ? ` ${words.join(' ')}` : ''));
      this.tools.append(b);
    }
  }

  /** Called every frame; touches the page only when something changed. */
  update(dtSeconds: number): void {
    const sim = this.sim;
    const view = this.view;
    setText(this.date, formatDate(sim.date));
    setText(this.population, String(sim.characters.length));
    this.money.hidden = sim.life === null;
    setText(this.money, moneyLine(sim));
    const badges = houseBadges(sim);
    const badgeKey = badges.map((b) => b.icon + b.title).join('|');
    if (badgeKey !== this.badgeKey) {
      this.badgeKey = badgeKey;
      this.badges.replaceChildren(
        ...badges.map((b) => {
          const node = el('span', 'house-badge', b.icon);
          node.title = b.title;
          return node;
        }),
      );
    }
    setText(this.night, sim.characters.some((c) => !c.away) ? '💤 Fast night' : '⏩ Nobody home');
    for (const [speed, b] of this.speedButtons) b.classList.toggle('on', this.ticker.speed === speed);
    for (const [level, b] of this.levelButtons) b.box.classList.toggle('on', view.level === level);
    this.nightButton.classList.toggle('on', this.fastNight);
    this.pathButton.classList.toggle('on', view.showPaths);
    this.voiceButton.classList.toggle('on', this.voices);
    this.followButton.classList.toggle('on', view.follow);
    this.peekButton.classList.toggle('on', view.peek && view.canPeek);
    this.peekButton.disabled = !view.canPeek;
    this.chronicleButton.classList.toggle('on', this.actions.chronicleOpen());
    this.night.hidden = !(this.ticker.fastForward && this.ticker.speed !== 0);

    this.updatePeople(dtSeconds);

    // What the picked character is up to.
    const c = view.selected === null ? undefined : sim.characters[view.selected];
    this.now.hidden = !c;
    if (c) setText(this.now, `${c.name} is ${describe(sim, c)}.`);

    // News: the latest thing worth telling about anyone, for a few seconds.
    const fresh = Math.min(sim.events.length, sim.eventCount - this.seenEvents);
    this.seenEvents = sim.eventCount;
    for (let i = sim.events.length - fresh; i < sim.events.length; i++) {
      const event = sim.events[i]!;
      const icon = CHRONICLE_ICONS[event.kind];
      if (icon) this.waitingNews = `${icon} ${event.text}`;
      else if (NEWS.has(event.kind)) this.waitingNews = event.text;
    }
    // At 30x news comes thick and fast: each line gets a moment before the next takes its place.
    this.newsAge += dtSeconds;
    if (this.waitingNews !== null && this.newsAge >= NEWS_HOLD) {
      setText(this.news, this.waitingNews);
      this.waitingNews = null;
      this.news.hidden = false;
      this.newsLeft = NEWS_SECONDS;
      this.newsAge = 0;
    }
    if (this.newsLeft > 0) {
      this.newsLeft -= dtSeconds;
      if (this.newsLeft <= 0) this.news.hidden = true;
    }
  }

  /** The people strip and the dots on the floor buttons. */
  private updatePeople(dtSeconds: number): void {
    const sim = this.sim;
    sim.characters.forEach((c, i) => this.chips[i]!.box.classList.toggle('selected', this.view.selected === c.id));

    this.stripAge += dtSeconds;
    if (this.stripAge < STRIP_SECONDS) return;
    this.stripAge = 0;
    const marks = this.actions.marks();
    const order = listOrder(sim.characters.length, marks);
    sim.characters.forEach((c, i) => {
      const chip = this.chips[i]!;
      const place = String(order.indexOf(c.id));
      if (chip.box.style.order !== place) chip.box.style.order = place;
      setText(chip.mark, marks[c.id] === 'favourite' ? ' ♥' : marks[c.id] === 'villain' ? ' 👎' : '');
      chip.box.classList.toggle('away', c.away !== null);
      const doing = describe(sim, c);
      if (chip.doing.textContent !== doing) {
        chip.doing.textContent = doing;
        chip.box.title = `${c.name} is ${doing}. Click to show (${i + 1})`;
      }
      setText(chip.face, faceOf(c));
      const stress = Math.round(c.stress);
      const width = `${stress}%`;
      if (chip.stress.style.width !== width) {
        chip.stress.style.width = width;
        chip.stress.parentElement!.title = `Stress ${stress}: ${stressWord(c.stress)}`;
        chip.stress.className = stress >= 75 ? 'fill high' : stress >= 50 ? 'fill raised' : stress >= 25 ? 'fill some' : 'fill';
      }
    });

    // Who is on which floor.
    const whereKey = sim.characters.map((c) => (c.away ? 'out' : c.level)).join(',');
    if (whereKey === this.whereKey) return;
    this.whereKey = whereKey;
    for (const [level, b] of this.levelButtons) {
      b.dots.replaceChildren(
        ...sim.characters
          .filter((c) => c.level === level && !c.away)
          .map((c) => {
            const dot = el('i', 'floor-dot');
            dot.style.background = css(c.color);
            dot.title = c.name;
            return dot;
          }),
      );
    }
  }
}
