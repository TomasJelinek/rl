import type { GameView } from '../render/view.ts';
import { DIRTY } from '../sim/agent/actions.ts';
import { actionOf } from '../sim/agent/life.ts';
import type { Sim } from '../sim/sim.ts';
import { el, setText } from './dom.ts';

/**
 * Things that float over the 3D view: a thought bubble over each character
 * (docs/DESIGN.md section 2) and a badge over each broken or filthy object.
 */
export class Overlays {
  private readonly layer = el('div', 'overlays');
  private readonly bubbles = new Map<number, HTMLElement>();
  private readonly badges = new Map<number, HTMLElement>();
  private readonly sim: Sim;
  private readonly view: GameView;

  constructor(root: HTMLElement, sim: Sim, view: GameView) {
    this.sim = sim;
    this.view = view;
    root.append(this.layer);
  }

  /** Called every frame, after the view has drawn. */
  update(): void {
    const sim = this.sim;
    for (const c of sim.characters) {
      // Asleep shows sleep; otherwise the thing in hand, or the thing they are off to do.
      let icon = '';
      let thinking = false;
      if (c.pose.asleep) icon = '💤';
      else if (c.task) {
        icon = actionOf(sim, c.task).icon;
        thinking = c.task.phase === 'going';
      }
      const at = icon ? this.view.bubbleAnchor(c.id) : null;
      let bubble = this.bubbles.get(c.id);
      if (!at) {
        if (bubble) bubble.hidden = true;
        continue;
      }
      if (!bubble) {
        bubble = el('div', 'bubble');
        this.bubbles.set(c.id, bubble);
        this.layer.append(bubble);
      }
      bubble.hidden = false;
      setText(bubble, icon);
      bubble.classList.toggle('thinking', thinking);
      bubble.classList.toggle('selected', this.view.selected === c.id);
      bubble.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
    }

    for (const object of sim.world.objects) {
      const dirty = object.dirt >= DIRTY;
      const at = object.broken || dirty ? this.view.objectAnchor(object) : null;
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
      setText(badge, `${object.broken ? '🔧' : ''}${dirty ? '🧽' : ''}`);
      badge.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }
}
