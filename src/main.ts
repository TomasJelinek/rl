import { ADVERTS } from './data/actions.ts';
import { NOVAKS } from './data/families.ts';
import { NOVAK_HOUSE } from './data/maps/novak-house.ts';
import { OBJECT_TYPES } from './data/objects.ts';
import { GameView, type Pick } from './render/view.ts';
import { DIRTY, WORTH_CLEANING } from './sim/agent/actions.ts';
import { fill } from './sim/core/text.ts';
import { Ticker } from './sim/core/ticker.ts';
import { Sim } from './sim/sim.ts';
import type { WorldObject } from './sim/world/types.ts';
import { Hud } from './ui/hud.ts';
import { Inspector } from './ui/inspector.ts';
import { Menu, type MenuSection } from './ui/menu.ts';
import { Overlays } from './ui/overlays.ts';
import './ui/style.css';

const sim = new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed: 1 });
const ticker = new Ticker();
const view = new GameView(document.getElementById('view')!, sim.world);
const ui = document.getElementById('ui')!;
const overlays = new Overlays(ui, sim, view);
const hud = new Hud(ui, sim, view, ticker);
const inspector = new Inspector(ui, sim, () => select(null));
const menu = new Menu(ui);

/** Picks a character to look at and give orders to, or nobody. */
function select(id: number | null): void {
  view.selected = id;
  const c = id === null ? undefined : sim.characters[id];
  if (c && c.level !== view.level) view.setLevel(c.level);
}

function objectState(object: WorldObject): string {
  if (object.broken) return ' (broken)';
  if (object.dirt >= DIRTY) return ' (filthy)';
  return '';
}

/** The menu for whatever was right-clicked: orders for the picked character, and meddling. */
function openMenu(pick: Pick, clientX: number, clientY: number): void {
  const c = view.selected === null ? undefined : sim.characters[view.selected];
  const object = pick.object;

  if (object) {
    const sections: MenuSection[] = [];
    if (c) {
      const taken = object.user !== null && object.user !== c.id;
      sections.push({
        heading: `${c.name}, …`,
        items: sim.catalog.menu(object).map(({ action, blocked }) => {
          const reason = blocked ?? (taken ? 'in use' : null);
          return {
            label: `${action.icon} ${fill(action.label, object.type.name)}`,
            ...(reason ? { note: reason, disabled: true } : {}),
            run: () => sim.enqueue({ type: 'do', character: c.id, object: object.index, action: action.id }),
          };
        }),
      });
    } else {
      sections.push({ items: [{ label: 'Click a person first to give orders', disabled: true }] });
    }
    // Meddling with the thing itself (section 9.8).
    const meddle: MenuSection = { heading: 'Meddle', items: [] };
    if (object.type.breakable) {
      meddle.items.push({
        label: object.broken ? '✨ Mend it' : '💥 Break it',
        run: () => sim.enqueue({ type: 'set-object', object: object.index, broken: !object.broken }),
      });
    }
    if (sim.catalog.getsDirty(object.type.id)) {
      const dirty = object.dirt >= WORTH_CLEANING;
      meddle.items.push({
        label: dirty ? '✨ Make it spotless' : '🧽 Make it filthy',
        run: () => sim.enqueue({ type: 'set-object', object: object.index, dirt: dirty ? 0 : 100 }),
      });
    }
    sections.push(meddle);
    menu.open(clientX, clientY, `${object.type.name}${objectState(object)}`, sections);
    return;
  }

  const tile = pick.tile;
  if (!tile) return;
  const room = sim.world.roomAtTile(tile.level, tile.x, tile.y);
  const walkable = sim.world.isWalkable(tile.level, tile.x, tile.y);
  menu.open(clientX, clientY, room ? room.name : 'Here', [
    {
      items: [
        c
          ? {
              label: `👣 ${c.name}, go here`,
              ...(walkable ? {} : { note: 'no room to stand', disabled: true }),
              run: () => sim.enqueue({ type: 'walk-to-tile', character: c.id, target: tile }),
            }
          : { label: 'Click a person first to give orders', disabled: true },
      ],
    },
  ]);
}

// --- Pointer: hover names things, left click picks a person, right click gives orders.
view.canvas.addEventListener('pointermove', (event) => {
  const pick = view.pick(event.clientX, event.clientY);
  view.setHover(pick);
  view.canvas.style.cursor = pick.character !== null ? 'pointer' : '';
  if (pick.character !== null) {
    const c = sim.characters[pick.character]!;
    hud.showTooltip(`${c.name} ${c.surname}`, event.clientX, event.clientY);
  } else if (pick.object) hud.showTooltip(`${pick.object.type.name}${objectState(pick.object)}`, event.clientX, event.clientY);
  else if (pick.tile) {
    const room = sim.world.roomAtTile(pick.tile.level, pick.tile.x, pick.tile.y);
    hud.showTooltip(room ? room.name : null, event.clientX, event.clientY);
  } else hud.showTooltip(null);
});
view.canvas.addEventListener('pointerleave', () => {
  view.setHover(null);
  hud.showTooltip(null);
});
view.canvas.addEventListener('click', (event) => {
  if (menu.isOpen) {
    menu.close();
    return;
  }
  const pick = view.pick(event.clientX, event.clientY);
  if (pick.character !== null) select(pick.character);
});
view.canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  hud.showTooltip(null);
  const pick = view.pick(event.clientX, event.clientY);
  if (pick.character !== null) {
    menu.close();
    select(pick.character);
  } else openMenu(pick, event.clientX, event.clientY);
});
// A click anywhere else on the page closes the menu.
window.addEventListener('pointerdown', (event) => {
  if (menu.isOpen && event.target !== view.canvas && !menu.contains(event.target)) menu.close();
});
view.canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    menu.close();
    view.zoomBy(event.deltaY > 0 ? 1.12 : 1 / 1.12);
  },
  { passive: false },
);

// --- Keyboard.
const held = new Set<string>();
window.addEventListener('keydown', (event) => {
  if (event.repeat && !event.key.startsWith('Arrow')) return;
  switch (event.key) {
    case ' ':
      ticker.speed = ticker.speed === 0 ? 1 : 0;
      break;
    case '1':
      ticker.speed = 1;
      break;
    case '2':
      ticker.speed = 5;
      break;
    case '3':
      ticker.speed = 30;
      break;
    case 'q':
    case 'Q':
      view.rotate(-1);
      break;
    case 'e':
    case 'E':
      view.rotate(1);
      break;
    case 'PageUp':
      view.setLevel(view.level + 1);
      break;
    case 'PageDown':
      view.setLevel(view.level - 1);
      break;
    case 'n':
    case 'N':
      hud.fastNight = !hud.fastNight;
      break;
    case 'o':
    case 'O':
      view.showPaths = !view.showPaths;
      break;
    case 'Tab':
      // The next person, round and round.
      select(((view.selected ?? -1) + 1) % sim.characters.length);
      break;
    case 'Escape':
      if (menu.isOpen) menu.close();
      else select(null);
      break;
    default:
      held.add(event.key);
      return;
  }
  event.preventDefault();
});
window.addEventListener('keyup', (event) => held.delete(event.key));
window.addEventListener('blur', () => held.clear());
window.addEventListener('resize', () => view.resize());

// --- The loop: real time in, simulation ticks out, then one drawn frame.
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;

  // With everyone asleep the night runs fast, until someone wakes.
  ticker.fastForward = hud.fastNight && sim.everyoneAsleep;
  const ticks = ticker.advance(dt);
  for (let i = 0; i < ticks; i++) {
    sim.step();
    if (ticker.fastForward && !sim.everyoneAsleep) {
      ticker.fastForward = false;
      break;
    }
  }

  const pan = dt * 0.9;
  if (held.has('ArrowLeft') || held.has('a')) view.pan(-pan, 0);
  if (held.has('ArrowRight') || held.has('d')) view.pan(pan, 0);
  if (held.has('ArrowUp') || held.has('w')) view.pan(0, -pan);
  if (held.has('ArrowDown') || held.has('s')) view.pan(0, pan);

  view.render(sim, ticker.fraction, dt);
  overlays.update();
  hud.update(dt);
  inspector.update(view.selected);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For poking at the game from the browser console.
Object.assign(window, { household: { sim, view, ticker } });
