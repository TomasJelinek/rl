import type { GameView } from '../render/view.ts';
import { DIRTY } from '../sim/agent/actions.ts';
import { iconOf } from '../sim/agent/life.ts';
import { burning } from '../sim/family/director.ts';
import { dreaming } from '../sim/family/dreams.ts';
import type { Sim } from '../sim/sim.ts';
import { css, el, setText } from './dom.ts';
import { MELTDOWN_ICONS, speechBubble } from './words.ts';

/**
 * At 30x a task can come and go between two frames. A bubble that kept up
 * would flicker, so what it shows stays for at least this long, in real
 * milliseconds.
 */
const ICON_HOLD = 380;
const ICON_GAP = 250;
const REACTION_HOLD = 800;
/** The room a bubble takes on the page, tail included, in pixels. Bubbles closer than this are stacked. */
const BUBBLE_WIDTH = 42;
const BUBBLE_HEIGHT = 44;

/** One character's bubble, the marker that stands in for it on other floors, and what they last showed. */
interface Bubble {
  box: HTMLElement;
  icon: HTMLElement;
  /** The sentence, while they are speaking at a speed it can be read at. */
  words: HTMLElement;
  said: string;
  /** The room it takes on the page, tail included. */
  w: number;
  h: number;
  tag: HTMLElement;
  reaction: HTMLElement;
  marker: HTMLElement;
  shown: string;
  shownAt: number;
  /** When there was last something to show. */
  wantedAt: number;
  reacting: string;
  reactingAt: number;
  reactingSeen: number;
  /** Where the bubble points on the page this frame, and how far it is raised to clear another bubble. */
  x: number;
  y: number;
  lift: number;
}

/**
 * Things that float over the 3D view: a thought bubble over each character
 * (docs/design.md section 2) and a badge over each broken or filthy object.
 */
export class Overlays {
  private readonly layer = el('div', 'overlays');
  private readonly bubbles = new Map<number, Bubble>();
  private readonly badges = new Map<number, HTMLElement>();
  /** Small marks on the floor plan: a lock on a locked door, a thing lying about. */
  private readonly marks = new Map<string, HTMLElement>();
  private readonly sim: Sim;
  private readonly view: GameView;
  private readonly speed: () => number;
  private lastUpdate = 0;

  /** `speed` is how fast the game is running: speech can only be read at 1x. */
  constructor(root: HTMLElement, sim: Sim, view: GameView, speed: () => number = () => 1) {
    this.sim = sim;
    this.view = view;
    this.speed = speed;
    root.append(this.layer);
  }

  /** Called every frame, after the view has drawn. `now` is real time in milliseconds. */
  update(now = performance.now()): void {
    const sim = this.sim;
    const shown: Bubble[] = [];
    for (const c of sim.characters) {
      let bubble = this.bubbles.get(c.id);
      if (!bubble) {
        bubble = this.build(css(c.color));
        this.bubbles.set(c.id, bubble);
      }
      const at = this.view.anchor(c.id);
      const picked = this.view.selected === c.id;

      // On another floor: no bubble, only which way they are and whose ghost it is.
      const away = at !== null && at.side !== 0;
      bubble.marker.hidden = !away;
      if (away) {
        setText(bubble.marker, `${at.side > 0 ? '▲' : '▼'} ${c.name.charAt(0)}`);
        bubble.marker.classList.toggle('selected', picked);
        bubble.marker.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
      }

      // Asleep shows sleep; otherwise the thing in hand, or the thing they are off to do.
      // Being ill or beside themself rides along as a small tag, or fills the bubble if it is empty.
      const melting = c.meltdown ? MELTDOWN_ICONS[c.meltdown.style] : '';
      let icon = c.pose.asleep ? '💤' : (iconOf(sim, c) ?? '');
      // A dream shows over the sleeper for a while (section 7.1).
      const dream = dreaming(sim, c);
      let tag = `${melting && melting !== icon ? melting : ''}${c.sick ? '🤒' : ''}${dream ? dream.icon : ''}`;
      // Speaking: at a speed that leaves time to read, the sentence itself;
      // faster, what it is about and in what tone (section 8.7).
      const speech = at !== null && !away ? speechBubble(c, sim.tick, this.speed()) : null;
      if (speech && !speech.text) {
        icon = speech.icon;
        tag = speech.tone || tag;
      }
      if (!icon) {
        icon = tag;
        tag = '';
      }

      // A passing reaction pops up beside the bubble, and stays long enough to be seen.
      const wanted = c.react?.icon ?? '';
      if (wanted) bubble.reactingSeen = now;
      if (wanted && wanted !== bubble.reacting && (bubble.reacting === '' || now - bubble.reactingAt >= REACTION_HOLD)) {
        bubble.reacting = wanted;
        bubble.reactingAt = now;
        setText(bubble.reaction, wanted);
        bubble.reaction.animate([{ transform: 'scale(0.3)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 260 });
      } else if (!wanted && bubble.reacting !== '' && now - bubble.reactingSeen >= REACTION_HOLD) bubble.reacting = '';

      // The icon changes at most a few times a second, and does not blink off in
      // the moment between one task and the next.
      if (icon) bubble.wantedAt = now;
      const settled = icon ? now - bubble.shownAt >= ICON_HOLD : now - bubble.wantedAt >= ICON_GAP;
      if (icon !== bubble.shown && (bubble.shown === '' || settled)) {
        bubble.shown = icon;
        bubble.shownAt = now;
      }

      const speaking = speech !== null && speech.text !== '';
      const visible = at !== null && !away && (speaking || bubble.shown !== '' || bubble.reacting !== '');
      bubble.box.hidden = !visible;
      if (!visible) continue;
      bubble.box.classList.toggle('speaking', speaking);
      bubble.words.hidden = !speaking;
      bubble.icon.hidden = speaking;
      if (speaking) {
        if (bubble.said !== speech.text) {
          bubble.said = speech.text;
          setText(bubble.words, speech.text);
          // Measured once a sentence: bubbles are stacked by the room they take.
          bubble.w = bubble.box.offsetWidth + 6;
          bubble.h = bubble.box.offsetHeight + 12;
        }
        bubble.tag.hidden = true;
        bubble.reaction.hidden = bubble.reacting === '';
        bubble.box.classList.remove('thinking');
        bubble.box.classList.toggle('selected', picked);
        bubble.x = at.x;
        bubble.y = at.y;
        shown.push(bubble);
        continue;
      }
      bubble.said = '';
      bubble.w = BUBBLE_WIDTH;
      bubble.h = BUBBLE_HEIGHT;
      // With nothing else to show, the reaction is the bubble.
      const alone = bubble.shown === '';
      setText(bubble.icon, alone ? bubble.reacting : bubble.shown);
      setText(bubble.tag, alone || bubble.shown !== icon ? '' : tag);
      bubble.tag.hidden = bubble.tag.textContent === '';
      bubble.reaction.hidden = alone || bubble.reacting === '';
      bubble.box.classList.toggle('thinking', !alone && c.task !== null && c.task.phase === 'going');
      bubble.box.classList.toggle('selected', picked);
      bubble.x = at.x;
      bubble.y = at.y;
      shown.push(bubble);
    }

    // People standing together would have their bubbles on top of each other:
    // the one further up the page is raised until it clears those below it.
    const ease = Math.min(1, Math.max(0, now - this.lastUpdate) / 100);
    this.lastUpdate = now;
    shown.sort((a, b) => b.y - a.y);
    shown.forEach((bubble, i) => {
      let top = bubble.y;
      for (let k = 0; k < i; k++) {
        const below = shown[k]!;
        const belowBottom = below.y - below.lift;
        const apart = (bubble.w + below.w) / 2;
        if (Math.abs(bubble.x - below.x) < apart && top > belowBottom - below.h && top - bubble.h < belowBottom) top = belowBottom - below.h;
      }
      bubble.lift += (bubble.y - top - bubble.lift) * ease;
      bubble.box.style.transform = `translate(${bubble.x.toFixed(1)}px, ${(bubble.y - bubble.lift).toFixed(1)}px) translate(-50%, -100%)`;
    });

    for (const object of sim.world.objects) {
      const dirty = object.dirt >= DIRTY;
      const alight = sim.family.fires.length > 0 && burning(sim, object);
      const at = object.broken || dirty || object.hidden || alight ? this.view.objectAnchor(object) : null;
      let badge = this.badges.get(object.index);
      if (!at) {
        if (badge) badge.hidden = true;
        continue;
      }
      if (!badge) {
        badge = el('div', 'badge');
        this.badges.set(object.index, badge);
        this.layer.append(badge);
      }
      badge.hidden = false;
      // Hidden by the Voice: only the player sees where it was.
      setText(badge, alight ? '🔥' : object.hidden ? '🫥' : `${object.broken ? '🔧' : ''}${dirty ? '🧽' : ''}`);
      badge.classList.toggle('fire', alight);
      badge.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
    }

    // A door locked with a key (not a bathroom in use), and things lying about on the floor.
    for (const door of sim.world.doors) {
      const locked = door.state === 'locked' && door.lockedBy === null;
      this.mark(`door:${door.index}`, '🔒', locked ? this.view.spotAnchor(door.level, (door.a.x + door.b.x) / 2 + 0.5, (door.a.y + door.b.y) / 2 + 0.5, 1.1) : null);
    }
    for (const item of sim.items) {
      const place = item.place;
      this.mark(`item:${item.id}`, item.icon, place.at === 'floor' ? this.view.spotAnchor(place.level, place.x + 0.5, place.y + 0.5, 0.15) : null);
    }
  }

  /** Puts a small mark over a spot of the floor, or takes it away. */
  private mark(key: string, icon: string, at: { x: number; y: number } | null): void {
    let mark = this.marks.get(key);
    if (!at) {
      if (mark) mark.hidden = true;
      return;
    }
    if (!mark) {
      mark = el('div', 'badge mark');
      this.marks.set(key, mark);
      this.layer.append(mark);
    }
    mark.hidden = false;
    setText(mark, icon);
    mark.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  /** A bubble in the character's own colour (docs/design.md section 4.11). */
  private build(color: string): Bubble {
    const box = el('div', 'bubble');
    const icon = el('span', 'bubble-icon');
    const words = el('span', 'bubble-words');
    words.hidden = true;
    const tag = el('span', 'bubble-tag');
    const reaction = el('span', 'bubble-reaction');
    const marker = el('div', 'ghost-tag');
    box.style.setProperty('--who', color);
    marker.style.setProperty('--who', color);
    box.append(icon, words, tag, reaction);
    box.hidden = true;
    marker.hidden = true;
    this.layer.append(box, marker);
    return { box, icon, words, said: '', w: BUBBLE_WIDTH, h: BUBBLE_HEIGHT, tag, reaction, marker, shown: '', shownAt: 0, wantedAt: 0, reacting: '', reactingAt: 0, reactingSeen: 0, x: 0, y: 0, lift: 0 };
  }
}
