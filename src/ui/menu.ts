import { el } from './dom.ts';

export interface MenuItem {
  label: string;
  /** Shown small on the right: why it cannot be done, or what it is. */
  note?: string;
  disabled?: boolean;
  run?: () => void;
}

export interface MenuSection {
  /** A small heading over the section. */
  heading?: string;
  items: MenuItem[];
}

/** The pop-up menu of orders (docs/design.md section 9.3). One at a time. */
export class Menu {
  private readonly box = el('div', 'menu panel');

  constructor(root: HTMLElement) {
    this.box.hidden = true;
    // Clicks inside the menu must not reach the game underneath.
    this.box.addEventListener('contextmenu', (event) => event.preventDefault());
    root.append(this.box);
  }

  get isOpen(): boolean {
    return !this.box.hidden;
  }

  open(clientX: number, clientY: number, title: string, sections: MenuSection[]): void {
    this.box.replaceChildren(el('div', 'menu-title', title));
    for (const section of sections) {
      if (section.items.length === 0) continue;
      if (section.heading) this.box.append(el('div', 'menu-heading', section.heading));
      for (const item of section.items) {
        const row = el('button', 'menu-item');
        row.append(el('span', '', item.label));
        if (item.note) row.append(el('span', 'menu-note', item.note));
        row.disabled = item.disabled === true || !item.run;
        row.addEventListener('click', () => {
          this.close();
          item.run?.();
        });
        this.box.append(row);
      }
    }
    this.box.hidden = false;
    // Keep it on the page.
    const { width, height } = this.box.getBoundingClientRect();
    const x = Math.max(4, Math.min(clientX, window.innerWidth - width - 4));
    const y = Math.max(4, Math.min(clientY, window.innerHeight - height - 4));
    this.box.style.left = `${x}px`;
    this.box.style.top = `${y}px`;
  }

  close(): void {
    this.box.hidden = true;
  }

  /** Whether a page element belongs to the menu. */
  contains(target: EventTarget | null): boolean {
    return target instanceof Node && this.box.contains(target);
  }
}
