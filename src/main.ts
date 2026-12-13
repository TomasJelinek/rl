import { ADVERTS } from './data/actions.ts';
import { NOVAK_THINGS } from './data/belongings.ts';
import { NOVAKS } from './data/families.ts';
import { EN } from './data/lang/en.ts';
import { NOVAK_HOUSE } from './data/maps/novak-house.ts';
import { OBJECT_TYPES } from './data/objects.ts';
import { GameView, type Pick } from './render/view.ts';
import { DIRTY, SOCIAL_ACTIONS, WORTH_CLEANING } from './sim/agent/actions.ts';
import { isFree } from './sim/agent/decide.ts';
import { describe } from './sim/agent/life.ts';
import { fill, the } from './sim/core/text.ts';
import { SPEEDS, Ticker } from './sim/core/ticker.ts';
import { Sim } from './sim/sim.ts';
import type { WorldObject } from './sim/world/types.ts';
import { ChroniclePanel } from './ui/chronicle.ts';
import { Hud } from './ui/hud.ts';
import { Inspector } from './ui/inspector.ts';
import { carried, itemName, itemsIn, POCKETS } from './sim/things/items.ts';
import { Menu, type MenuSection } from './ui/menu.ts';
import { Overlays } from './ui/overlays.ts';
import { Voices } from './ui/voice.ts';
import { Appeals, VoiceBar } from './ui/voicebar.ts';
import './ui/style.css';

const sim = new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed: 1, language: EN, belongings: NOVAK_THINGS });
const ticker = new Ticker();
const view = new GameView(document.getElementById('view')!, sim.world);
const ui = document.getElementById('ui')!;
const overlays = new Overlays(ui, sim, view, () => ticker.effectiveSpeed);
// Speech is heard only where it can be seen and read: on the floor in view, at 1x.
const voices = new Voices(sim, (speaker) => ticker.effectiveSpeed === 1 && speaker.level === view.level);
const chronicle = new ChroniclePanel(ui, sim, show);
const hud = new Hud(ui, sim, view, ticker, {
  pick: show,
  toggleChronicle: () => chronicle.toggle(),
  chronicleOpen: () => chronicle.isOpen,
});
const inspector = new Inspector(ui, sim, () => select(null), show);
// In development only: a handle on the game from the browser's console.
if (import.meta.env.DEV) Object.assign(window, { household: { sim, view, ticker } });
const menu = new Menu(ui);
const voiceBar = new VoiceBar(ui, sim, () => view.selected);
const appeals = new Appeals(ui, sim, show);

/** Picks a character to look at and give orders to, or nobody. */
function select(id: number | null): void {
  view.selected = id;
  const c = id === null ? undefined : sim.characters[id];
  if (c && c.level !== view.level) view.setLevel(c.level);
}

/** Picks a character and brings them into view: their floor, and the camera over to them. */
function show(id: number): void {
  const c = sim.characters[id];
  if (!c) return;
  select(id);
  view.centreOn(c.x, c.y);
}

/** One step slower or faster, without passing through pause. */
function changeSpeed(step: 1 | -1): void {
  const index = SPEEDS.indexOf(ticker.speed) + step;
  if (index >= 1 && index < SPEEDS.length) ticker.speed = SPEEDS[index]!;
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

  // Another person: what the picked one can do to them (section 4.8).
  const other = pick.character === null ? undefined : sim.characters[pick.character];
  if (c && other) {
    const reason = c.meltdown ? 'in no state to listen' : other.pose.asleep ? 'asleep' : null;
    menu.open(clientX, clientY, `${other.name} ${other.surname}`, [
      {
        heading: `${c.name}, …`,
        items: SOCIAL_ACTIONS.map((action) => ({
          label: `${action.icon} ${action.label.replace('{name}', other.name)}`,
          ...(reason ? { note: reason, disabled: true } : {}),
          run: () => sim.enqueue({ type: 'do-to', character: c.id, target: other.id, action: action.id }),
        })),
      },
    ]);
    return;
  }

  if (object) {
    const sections: MenuSection[] = [];
    if (c) {
      const taken = !isFree(object, c.id);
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
    // What may be kept in it besides its everyday stock: a cake in the fridge.
    const stored = object.type.stock ? sim.catalog.itemsOf(object.type.id) : [];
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
    if (object.type.stock) {
      const empty = object.stock <= 0;
      meddle.items.push({
        label: empty ? '🧺 Fill it up' : '🕳️ Empty it',
        run: () => sim.enqueue({ type: 'set-object', object: object.index, stock: empty ? object.type.stock! : 0 }),
      });
    }
    for (const item of stored) {
      const there = (object.items[item] ?? 0) > 0;
      meddle.items.push({
        label: there ? `🫳 Take the ${item} away` : `🫴 Put ${item} in it`,
        run: () => sim.enqueue({ type: 'set-object', object: object.index, items: { ...object.items, [item]: there ? 0 : 3 } }),
      });
    }
    if (object.type.small) {
      meddle.items.push({
        label: object.hidden ? '🫴 Put it back' : '🫥 Hide it',
        run: () => sim.enqueue({ type: 'hide', object: object.index, hidden: !object.hidden }),
      });
    }
    // What is kept in it (section 10.2), and moving it behind everyone's back.
    if (object.type.holds) {
      const full = c ? carried(sim, c).length >= POCKETS : false;
      for (const item of itemsIn(sim, object)) {
        meddle.items.push(
          c
            ? { label: `🫳 Slip ${itemName(sim, item)} into ${c.name}'s pocket`, ...(full ? { note: 'pockets full', disabled: true } : {}), run: () => sim.enqueue({ type: 'move-item', item: item.id, place: { at: 'pocket', who: c.id } }) }
            : { label: `${item.icon} ${itemName(sim, item)} is in here`, note: 'click a person to move it', disabled: true },
        );
      }
      if (c) {
        for (const item of carried(sim, c)) {
          meddle.items.push({ label: `🫴 Slip ${itemName(sim, item)} out of ${c.name}'s pocket, into here`, run: () => sim.enqueue({ type: 'move-item', item: item.id, place: { at: 'object', index: object.index } }) });
        }
      }
    }
    if (meddle.items.length > 0) sections.push(meddle);
    // Telling the picked person something about it, true or not (section 9.4).
    if (c && (object.type.breakable || object.type.stock)) {
      const tell: MenuSection = { heading: `Tell ${c.name} that it …`, items: [] };
      const say = (label: string, relation: 'works' | 'holds' | 'has', value: boolean, item?: string): void => {
        tell.items.push({ label, run: () => sim.enqueue({ type: 'tell', character: c.id, object: object.index, relation, value, ...(item ? { item } : {}) }) });
      };
      if (object.type.breakable) {
        say('🗣️ … is broken', 'works', false);
        say('🗣️ … works', 'works', true);
      }
      if (object.type.stock) {
        say('🗣️ … is empty', 'holds', false);
        say('🗣️ … is full', 'holds', true);
      }
      for (const item of stored) {
        say(`🗣️ … has ${item} in it`, 'has', true, item);
        say(`🗣️ … has no ${item} in it`, 'has', false, item);
      }
      sections.push(tell);
    }
    menu.open(clientX, clientY, `${object.type.name}${objectState(object)}`, sections);
    return;
  }

  const tile = pick.tile;
  if (!tile) return;
  const room = sim.world.roomAtTile(tile.level, tile.x, tile.y);
  const walkable = sim.world.isWalkable(tile.level, tile.x, tile.y);
  // A door beside this tile can be locked or unlocked behind everyone's back (section 9.8).
  const doors = sim.world.doors.filter((d) => [d.a, d.b].some((t) => t.level === tile.level && t.x === tile.x && t.y === tile.y));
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
    {
      heading: 'Meddle',
      items: [
        ...doors.map((door) => ({
          label: door.state === 'locked' ? `🔓 Unlock ${the(door.name)}` : `🔒 Lock ${the(door.name)}`,
          run: () => sim.enqueue({ type: 'set-door', door: door.index, state: door.state === 'locked' ? ('closed' as const) : ('locked' as const) }),
        })),
        // A thing lying here can be slipped into the picked person's pocket.
        ...(c
          ? sim.items
              .filter((item) => item.place.at === 'floor' && item.place.level === tile.level && item.place.x === tile.x && item.place.y === tile.y)
              .map((item) => ({ label: `🫳 Slip ${itemName(sim, item)} into ${c.name}'s pocket`, ...(carried(sim, c).length >= POCKETS ? { note: 'pockets full', disabled: true } : {}), run: () => sim.enqueue({ type: 'move-item', item: item.id, place: { at: 'pocket', who: c.id } }) }))
          : []),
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
    hud.showTooltip(`${c.name} ${c.surname}: ${describe(sim, c)}`, event.clientX, event.clientY);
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
  if (voiceBar.isOpen) {
    // While the Voice is speaking, a click in the world puts what was clicked into the sentence (section 9.2).
    const room = pick.tile ? sim.world.roomAtTile(pick.tile.level, pick.tile.x, pick.tile.y) : null;
    voiceBar.insert({ character: pick.character, object: pick.object, room: room ? room.id : null });
    return;
  }
  if (pick.character !== null) select(pick.character);
});
view.canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  hud.showTooltip(null);
  const pick = view.pick(event.clientX, event.clientY);
  if (pick.character === null || (view.selected !== null && pick.character !== view.selected)) openMenu(pick, event.clientX, event.clientY);
  else {
    // Nobody is picked yet, or it is the picked one again.
    menu.close();
    select(pick.character);
  }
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
/** Peeking with X: held down it lasts as long as the key; a quick tap keeps it on until the next press. */
const TAP_MS = 300;
let peekKeyAt = 0;
let peekWasOn = false;
window.addEventListener('keydown', (event) => {
  // The Voice bar has the keyboard while it is open.
  if (voiceBar.isOpen) {
    if (event.key === 'Escape') voiceBar.close();
    return;
  }
  if (event.repeat && !event.key.startsWith('Arrow')) return;
  // The number keys pick a person. By where the key is, so it works on any keyboard layout.
  const digit = /^Digit([1-9])$/.exec(event.code);
  if (digit && !event.ctrlKey && !event.altKey && !event.metaKey) {
    const id = Number(digit[1]) - 1;
    if (id < sim.characters.length) show(id);
    event.preventDefault();
    return;
  }
  switch (event.key) {
    case ' ':
      ticker.speed = ticker.speed === 0 ? 1 : 0;
      break;
    case ',':
      changeSpeed(-1);
      break;
    case '.':
      changeSpeed(1);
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
    case 'm':
    case 'M':
      hud.voices = !hud.voices;
      break;
    case 'o':
    case 'O':
      view.showPaths = !view.showPaths;
      break;
    case 'f':
    case 'F':
      view.follow = !view.follow;
      break;
    case 'c':
    case 'C':
      chronicle.toggle();
      break;
    case 'x':
    case 'X':
      // Nothing lies below the cellar.
      if (!view.canPeek) break;
      peekWasOn = view.peek;
      peekKeyAt = performance.now();
      view.peek = true;
      break;
    case 'Enter':
      // Speak to the picked person (section 9.2). With nobody picked, the first one is.
      if (view.selected === null) show(0);
      voiceBar.open();
      break;
    case 'Tab':
      // The next person, round and round.
      show(((view.selected ?? -1) + 1) % sim.characters.length);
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
window.addEventListener('keyup', (event) => {
  if (voiceBar.isOpen || (event.key !== 'x' && event.key !== 'X')) return;
  // Let go after holding, or a second tap: back to the plain view. A first quick tap leaves it on.
  if (peekWasOn || performance.now() - peekKeyAt > TAP_MS) view.peek = false;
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

  draw(dt);
  requestAnimationFrame(frame);
}

/** Draws one frame of everything: the view, and the page laid over it. */
function draw(dt: number): void {
  view.render(sim, ticker.fraction, dt);
  overlays.update();
  voices.enabled = hud.voices;
  voices.update();
  hud.update(dt);
  inspector.update(view.selected);
  chronicle.update();
  voiceBar.update();
  appeals.update();
}
requestAnimationFrame(frame);

// For poking at the game from the browser console: `household.sim.run(2000); household.draw(0.1)`.
Object.assign(window, { household: { sim, view, ticker, hud, chronicle, voiceBar, select, show, draw: (dt = 0) => draw(dt) } });
