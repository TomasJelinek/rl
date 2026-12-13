import { dateAtTick, formatClock } from '../sim/core/calendar.ts';
import type { EventKind, Sim, SimEvent } from '../sim/sim.ts';
import { css, el } from './dom.ts';

/** A small picture for each kind of event the Chronicle keeps. */
export const CHRONICLE_ICONS: Partial<Record<EventKind, string>> = {
  queue: '🚪',
  'gave-up': '🙄',
  'walked-in': '🙈',
  caught: '😳',
  meltdown: '💥',
  calmed: '😮‍💨',
  mishap: '🔥',
  sick: '🤒',
  well: '💪',
  retched: '🤢',
  hug: '🤗',
  row: '💢',
  prank: '😈',
  comfort: '🫂',
  sorry: '🙇',
  'found-out': '🔎',
  snubbed: '😒',
  thanked: '🙏',
  feared: '😨',
  overcame: '🦁',
  wish: '🌟',
  broke: '🔧',
  repaired: '🛠️',
  accident: '💦',
  collapsed: '💤',
  word: '🤬',
  forbade: '🚫',
  deal: '🤝',
  'deal-kept': '✅',
  'deal-broken': '💔',
  'promise-kept': '🎁',
  'promise-broken': '🥀',
  missed: '🤷',
  returned: '🫴',
  'locked-out': '🔔',
  'let-in': '🗝️',
  'climbed-in': '🧗',
  'slept-out': '🌙',
  'sneaked-out': '🥷',
  punished: '⛔',
  deed: '🤫',
  case: '🕵️',
  'told-off': '☝️',
  accused: '🫵',
  confessed: '😔',
  unsolved: '❓',
  lie: '🤥',
  gossip: '🗣️',
  blackmail: '💰',
  'told-on': '📣',
  sided: '🛡️',
  offended: '😤',
  nickname: '🏷️',
  'running-joke': '🔁',
  work: '💼',
  school: '🎒',
  report: '📄',
  short: '🪙',
  ritual: '🍽️',
  'missed-ritual': '🪑',
  skill: '📈',
  'great-day': '🌞',
  coping: '🫖',
  'dream-told': '💭',
  'sleep-talk': '😴',
  director: '🎲',
  scuffle: '🥊',
  fire: '🔥',
  brigade: '🚒',
  'fire-out': '🧯',
  challenge: '🏆',
  'chore-claimed': '🧼',
  'chore-skipped': '🧹',
  unfair: '⚖️',
  curfew: '🕙',
  'slipped-out': '🌃',
  'got-away': '😏',
  grounded: '🚪',
  'prank-war': '⚔️',
};

/** How many lines the panel shows: the newest ones. The rest stay in the simulation. */
export const CHRONICLE_LINES = 150;
/** The panel is rebuilt at most this often, in real milliseconds. */
const REFRESH = 300;

export interface ChronicleLine {
  /** "07:42" */
  clock: string;
  icon: string;
  text: string;
  /** The id of the character it is about. */
  character: number;
}

export interface ChronicleDay {
  /** The running day count, from 1. */
  day: number;
  /** "Tuesday" */
  weekday: string;
  /** Newest first. */
  lines: ChronicleLine[];
}

/**
 * The newest events as the panel shows them: newest first, in groups of one
 * game day. `events` is oldest first, as the simulation keeps them.
 */
export function chronicleDays(events: readonly SimEvent[], limit = CHRONICLE_LINES): ChronicleDay[] {
  const days: ChronicleDay[] = [];
  for (let i = events.length - 1; i >= Math.max(0, events.length - limit); i--) {
    const event = events[i]!;
    const date = dateAtTick(event.tick);
    let group = days[days.length - 1];
    if (!group || group.day !== date.day) {
      group = { day: date.day, weekday: date.weekday, lines: [] };
      days.push(group);
    }
    group.lines.push({ clock: formatClock(date), icon: CHRONICLE_ICONS[event.kind] ?? '•', text: event.text, character: event.character });
  }
  return days;
}

/**
 * Cuts a sentence at the names in it, so each name can be shown in its
 * owner's colour: "Tom told Hana." gives ["", "Tom", " told ", "Hana", "."].
 * Names are at the odd places.
 */
export function splitAtNames(text: string, names: readonly string[]): string[] {
  if (names.length === 0) return [text];
  return text.split(new RegExp(`\\b(${names.join('|')})\\b`));
}

/**
 * The Chronicle (docs/design.md section 2): the family's story so far, newest
 * first. It only reads the simulation. Clicking a line picks the person it is
 * about.
 */
export class ChroniclePanel {
  private readonly box = el('div', 'chronicle panel');
  private readonly list = el('div', 'chronicle-list');
  private readonly sim: Sim;
  private readonly onPick: (id: number) => void;
  private shownKey = '';
  private refreshedAt = -Infinity;

  constructor(root: HTMLElement, sim: Sim, onPick: (id: number) => void) {
    this.sim = sim;
    this.onPick = onPick;
    const header = el('div', 'chronicle-head');
    const close = el('button', 'close', '✕');
    close.title = 'Close (C)';
    close.addEventListener('click', () => this.toggle());
    header.append(el('div', 'chronicle-title', 'Chronicle'), close);
    this.box.append(header, this.list);
    this.box.hidden = true;
    root.append(this.box);
  }

  get isOpen(): boolean {
    return !this.box.hidden;
  }

  toggle(): void {
    this.box.hidden = !this.box.hidden;
    // Fill it at once when it opens.
    this.refreshedAt = -Infinity;
  }

  /** Called every frame; rebuilds the list only when open, changed, and not too often. */
  update(now = performance.now()): void {
    if (this.box.hidden || now - this.refreshedAt < REFRESH) return;
    this.refreshedAt = now;
    const events = this.sim.chronicle;
    const last = events[events.length - 1];
    const key = `${events.length}:${last ? last.tick : 0}:${last ? last.text : ''}`;
    if (key === this.shownKey) return;
    this.shownKey = key;

    const people = this.sim.characters;
    const names = people.map((c) => c.name);
    const colors = new Map(people.map((c) => [c.name, css(c.color)]));
    const nodes: HTMLElement[] = [];
    for (const day of chronicleDays(events)) {
      const heading = el('div', 'chronicle-day', day.weekday);
      heading.append(el('span', '', ` · day ${day.day}`));
      nodes.push(heading);
      for (const line of day.lines) {
        const row = el('button', 'chronicle-line');
        row.style.setProperty('--who', css(people[line.character]?.color ?? 0xffffff));
        const text = el('span', 'chronicle-text');
        splitAtNames(line.text, names).forEach((part, i) => {
          if (i % 2 === 0) text.append(part);
          else {
            const name = el('b', '', part);
            name.style.setProperty('--who', colors.get(part) ?? '#fff');
            text.append(name);
          }
        });
        row.append(el('span', 'chronicle-clock', line.clock), el('span', 'chronicle-icon', line.icon), text);
        row.addEventListener('click', () => this.onPick(line.character));
        nodes.push(row);
      }
    }
    if (nodes.length === 0) nodes.push(el('div', 'chronicle-empty', 'Nothing worth telling yet.'));
    this.list.replaceChildren(...nodes);
  }
}
