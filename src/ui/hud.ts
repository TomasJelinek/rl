import type { GameView } from '../render/view.ts';
import { describe } from '../sim/agent/life.ts';
import { formatDate } from '../sim/core/calendar.ts';
import { SPEEDS, type Speed, type Ticker } from '../sim/core/ticker.ts';
import type { EventKind, Sim } from '../sim/sim.ts';
import { button, el, setText } from './dom.ts';

const SPEED_LABELS: Record<Speed, string> = { 0: 'Pause', 1: '1x', 5: '5x', 30: '30x' };
/** Events worth a line on screen when they happen. */
const NEWS: ReadonlySet<EventKind> = new Set<EventKind>(['refused', 'no-route', 'accident', 'collapsed', 'broke', 'repaired', 'cleaned']);
/** How long a piece of news stays up, in real seconds. */
const NEWS_SECONDS = 7;

/**
 * The HTML laid over the 3D view: top bar, floor switcher, camera buttons,
 * status line and tooltip. It reads the simulation and never changes it.
 */
export class Hud {
  /** Whether the night runs fast while everyone is asleep (docs/DESIGN.md section 2). */
  fastNight = true;

  private readonly date = el('div', 'date');
  private readonly population = el('b', '');
  private readonly night = el('div', 'night', '💤 Fast night');
  private readonly speedButtons = new Map<Speed, HTMLButtonElement>();
  private readonly levelButtons = new Map<number, HTMLButtonElement>();
  private readonly nightButton: HTMLButtonElement;
  private readonly pathButton: HTMLButtonElement;
  private readonly now = el('div', 'now');
  private readonly news = el('div', 'news');
  private readonly tooltip = el('div', 'tooltip panel');
  private seenEvents = 0;
  private newsLeft = 0;
  private readonly sim: Sim;
  private readonly view: GameView;
  private readonly ticker: Ticker;

  constructor(root: HTMLElement, sim: Sim, view: GameView, ticker: Ticker) {
    this.sim = sim;
    this.view = view;
    this.ticker = ticker;

    // --- Top bar: date, speed, summary numbers.
    const top = el('div', 'topbar panel');
    const speeds = el('div', 'buttons');
    for (const speed of SPEEDS) {
      const b = button(SPEED_LABELS[speed], speed === 0 ? 'Pause (Space)' : `Speed ${speed}x (${SPEEDS.indexOf(speed)})`, () => {
        ticker.speed = speed;
      });
      this.speedButtons.set(speed, b);
      speeds.append(b);
    }
    this.night.hidden = true;
    const stat = el('div', 'stat', 'Population ');
    stat.append(this.population);
    top.append(this.date, speeds, this.night, el('div', 'spacer'), stat);

    // --- Floor switcher and camera.
    const side = el('div', 'side panel');
    const floors = el('div', 'group');
    floors.append(el('div', 'label', 'Floor'));
    for (const level of [...sim.world.levels].reverse()) {
      const b = button(sim.world.levelName(level), 'Show this floor (PgUp / PgDn)', () => view.setLevel(level));
      this.levelButtons.set(level, b);
      floors.append(b);
    }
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
    this.nightButton = button('Fast night', 'Run the night fast while everyone is asleep (N)', () => {
      this.fastNight = !this.fastNight;
    });
    this.pathButton = button('Route', 'Show the route being walked (O)', () => {
      view.showPaths = !view.showPaths;
    });
    options.append(this.nightButton, this.pathButton);
    side.append(floors, camera, options);

    // --- Status line.
    const status = el('div', 'status panel');
    this.news.hidden = true;
    status.append(
      this.news,
      this.now,
      el('div', 'hint', 'Click a person · right-click a thing to give an order · Q/E turn · wheel zoom'),
    );

    this.tooltip.hidden = true;
    root.append(top, side, status, this.tooltip);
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

  /** Called every frame; touches the page only when something changed. */
  update(dtSeconds: number): void {
    const sim = this.sim;
    setText(this.date, formatDate(sim.date));
    setText(this.population, String(sim.characters.length));
    for (const [speed, b] of this.speedButtons) b.classList.toggle('on', this.ticker.speed === speed);
    for (const [level, b] of this.levelButtons) b.classList.toggle('on', this.view.level === level);
    this.nightButton.classList.toggle('on', this.fastNight);
    this.pathButton.classList.toggle('on', this.view.showPaths);
    this.night.hidden = !(this.ticker.fastForward && this.ticker.speed !== 0);

    // What the picked character (or else the first) is up to.
    const c = sim.characters[this.view.selected ?? 0] ?? sim.characters[0]!;
    setText(this.now, `${c.name} is ${describe(sim, c)}.`);

    // News: the latest thing worth telling, for a few seconds.
    const fresh = Math.min(sim.events.length, sim.eventCount - this.seenEvents);
    this.seenEvents = sim.eventCount;
    for (let i = sim.events.length - fresh; i < sim.events.length; i++) {
      const event = sim.events[i]!;
      if (!NEWS.has(event.kind)) continue;
      setText(this.news, event.text);
      this.news.hidden = false;
      this.newsLeft = NEWS_SECONDS;
    }
    if (this.newsLeft > 0) {
      this.newsLeft -= dtSeconds;
      if (this.newsLeft <= 0) this.news.hidden = true;
    }
  }
}
