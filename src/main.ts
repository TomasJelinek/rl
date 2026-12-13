import { ADVERTS } from './data/actions.ts';
import { NOVAK_THINGS } from './data/belongings.ts';
import { cleanEdits, customHousehold, editsOf, type PersonEdit } from './data/custom.ts';
import { NOVAKS } from './data/families.ts';
import { NOVAK_LIFE } from './data/life.ts';
import { EN } from './data/lang/en.ts';
import { NOVAK_HOUSE } from './data/maps/novak-house.ts';
import { OBJECT_TYPES } from './data/objects.ts';
import { GameView, type Pick } from './render/view.ts';
import { DIRTY, SOCIAL_ACTIONS, WORTH_CLEANING } from './sim/agent/actions.ts';
import { isFree } from './sim/agent/decide.ts';
import { describe } from './sim/agent/life.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, formatClock } from './sim/core/calendar.ts';
import { fill, the } from './sim/core/text.ts';
import { SPEEDS, Ticker } from './sim/core/ticker.ts';
import { awayText } from './sim/family/week.ts';
import { Sim, type EventKind, type SimEvent } from './sim/sim.ts';
import type { WorldObject } from './sim/world/types.ts';
import { ChroniclePanel } from './ui/chronicle.ts';
import { FamilyEditor } from './ui/editor.ts';
import { Drawers, Hints, Toasts } from './ui/extras.ts';
import { Hud } from './ui/hud.ts';
import { Inspector, type MarkBook } from './ui/inspector.ts';
import { PHOTO_GAP_HOURS, alertFor, hintProgress, nextHint, photoCaption, worthPhoto } from './ui/life.ts';
import { askResume, latestSave, loadPrefs, memoryStore, readFamily, readSave, readSeed, savePrefs, takeResume, writeFamily, writeSave, writeSeed, type Slot, type Store } from './ui/store.ts';
import { carried, itemName, itemsIn, POCKETS } from './sim/things/items.ts';
import { Menu, type MenuSection } from './ui/menu.ts';
import { Overlays } from './ui/overlays.ts';
import { Voices } from './ui/voice.ts';
import { Appeals, VoiceBar } from './ui/voicebar.ts';
import './ui/style.css';

/** What the browser keeps between visits, or null where it will not keep anything. */
function browserStore(): Store | null {
  try {
    const store = window.localStorage;
    store.getItem('household.prefs');
    return store;
  } catch {
    return null;
  }
}

const browser = browserStore();
/** Whether anything outlasts the page: without it there is no saving, and nothing to start again from. */
const lasting = browser !== null;
const store = browser ?? memoryStore();
const FORGETFUL = 'This browser will not keep anything for the game, so that cannot be done here.';
const prefs = loadPrefs(store);
/** Every hobby there is something to do for, for the family editor. */
const HOBBIES = [...new Set([...Object.values(ADVERTS).flatMap((actions) => actions.map((a) => a.hobby ?? '')), ...NOVAKS.flatMap((p) => Object.keys(p.hobbies))])].filter((h) => h !== '').sort();

// --- Which game this is: one that was kept and asked for, or a new one, with the family as the editor left it.
const resumed = takeResume(store);
const kept = resumed ? readSave(store, resumed) : null;
const family: PersonEdit[] | null = cleanEdits(kept ? kept.family : readFamily(store), NOVAKS, HOBBIES);
const seed = kept ? kept.seed : readSeed(store);
const home = customHousehold({ people: NOVAKS, things: NOVAK_THINGS, life: NOVAK_LIFE, map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES }, family);
const fresh = (): Sim => new Sim({ map: home.map, objectTypes: home.objectTypes, adverts: ADVERTS, people: home.people, seed, language: EN, belongings: home.things, life: home.life });
let bootNote = '';
let started = fresh();
if (kept) {
  try {
    started.load(kept.game);
    // A new game from here is with this family, and a page opened again starts from this one's Monday.
    writeFamily(store, family);
    writeSeed(store, seed);
  } catch {
    // A save that breaks half way in leaves nothing to play: a clean start instead.
    started = fresh();
    bootNote = 'That game could not be opened. A new one has started instead.';
  }
}
const sim = started;
const ticker = new Ticker();
const view = new GameView(document.getElementById('view')!, sim.world);
const ui = document.getElementById('ui')!;
/** Hearts and thumbs-down (section 2): kept with the settings. */
const marks: MarkBook = {
  all: () => prefs.marks,
  toggle(id, mark) {
    if (prefs.marks[id] === mark) delete prefs.marks[id];
    else prefs.marks[id] = mark;
    savePrefs(store, prefs);
  },
};
const overlays = new Overlays(ui, sim, view, () => ticker.effectiveSpeed);
// Speech is heard only where it can be seen and read: on the floor in view, at 1x.
const voices = new Voices(sim, (speaker) => ticker.effectiveSpeed === 1 && speaker.level === view.level);
const chronicle = new ChroniclePanel(ui, sim, show);
const hud = new Hud(ui, sim, view, ticker, {
  pick: show,
  toggleChronicle: () => {
    drawers.close();
    chronicle.toggle();
  },
  chronicleOpen: () => chronicle.isOpen,
  marks: marks.all,
});
const inspector = new Inspector(ui, sim, () => select(null), show, marks);
const toasts = new Toasts(ui, sim, show);
const hints = new Hints(ui, () => {
  prefs.hints = false;
  savePrefs(store, prefs);
});

/** When each kept game is from, so that nobody has to open one to say. */
const keptWhen: Record<Slot, string | null> = { save: readSave(store, 'save')?.when ?? null, autosave: readSave(store, 'autosave')?.when ?? null };

/** Keeps the game as it is now. */
function keep(slot: Slot): boolean {
  const date = sim.date;
  const when = `${date.weekday} ${formatClock(date)}, day ${date.day}`;
  const done = lasting && writeSave(store, slot, { v: 1, when, stamp: Date.now(), seed, family, game: sim.save() });
  if (done) keptWhen[slot] = when;
  return done;
}

/** Opens a kept game: the page starts again with it. */
function load(slot: Slot): void {
  if (!lasting || !askResume(store, slot)) {
    toasts.offer(FORGETFUL, 'Right', () => {});
    return;
  }
  window.location.reload();
}

/** Monday morning again: the same family, or the one the editor made, and different luck. */
function newGame(): void {
  // Where nothing is kept it is the same Monday again, luck and all.
  if (lasting) writeSeed(store, 1 + Math.floor(Math.random() * 1_000_000_000));
  window.location.reload();
}

/** A picture for the album: of the view as it is, or of somebody on the floor in view. */
function takePhoto(text: string, character: number, at: { x: number; y: number } | null, tick = sim.tick): void {
  const url = view.photo(at);
  if (url) drawers.addPhoto({ url, caption: photoCaption(tick, text), character });
}

/** A picture by hand: of the view, with a word about the picked person if they are in it. */
function snap(): void {
  const picked = view.selected === null ? undefined : sim.characters[view.selected];
  // Somebody who is out, or on another floor, is not in the picture.
  const c = picked && !picked.away && picked.level === view.level ? picked : undefined;
  takePhoto(c ? `${c.name} is ${describe(sim, c)}.` : 'The house.', c ? c.id : 0, null);
}

const editor = new FamilyEditor(ui, NOVAKS, HOBBIES, (edits) => {
  if (!lasting || !writeFamily(store, edits)) {
    editor.close();
    toasts.offer(FORGETFUL, 'Right', () => {});
    return;
  }
  newGame();
});
const drawers = new Drawers(ui, sim, {
  prefs,
  prefsChanged: () => savePrefs(store, prefs),
  opened: () => chronicle.isOpen && chronicle.toggle(),
  takePhoto: snap,
  save: () => (keep('save') ? `Kept: ${sim.date.weekday} ${formatClock(sim.date)}.` : 'It could not be kept: the browser has no room, or will not keep things.'),
  saved: (slot) => keptWhen[slot],
  load,
  newGame,
  editFamily: () => editor.open(family ?? editsOf(NOVAKS)),
  pick: show,
});
hud.addTools(...drawers.buttons.values());
if (bootNote) toasts.offer(bootNote, 'Right', () => {});
else if (!kept) {
  // Something was kept the last time: offer it, and start a new game meanwhile.
  const slot = latestSave(store);
  if (slot) toasts.offer(`A game was kept: ${keptWhen[slot]}.`, 'Continue it', () => load(slot));
}
const menu = new Menu(ui);
const voiceBar = new VoiceBar(ui, sim, () => view.selected);
const appeals = new Appeals(ui, sim, show);

/** Whether the player has ever picked anyone: the first hint is about that. */
let pickedOnce = false;

/** Picks a character to look at and give orders to, or nobody. */
function select(id: number | null): void {
  view.selected = id;
  if (id !== null) pickedOnce = true;
  const c = id === null ? undefined : sim.characters[id];
  // Somebody who is out is picked, but there is nowhere to look.
  if (c && !c.away && c.level !== view.level) view.setLevel(c.level);
}

/** Picks a character and brings them into view: their floor, and the camera over to them. */
function show(id: number): void {
  const c = sim.characters[id];
  if (!c) return;
  select(id);
  if (!c.away) view.centreOn(c.x, c.y);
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
  const picked = view.selected === null ? undefined : sim.characters[view.selected];
  // Nobody takes orders who is not at home.
  const c = picked?.away ? undefined : picked;
  const nobody = picked?.away ? `${picked.name} is ${awayText(picked)}` : 'Click a person first to give orders';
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
      sections.push({ items: [{ label: nobody, disabled: true }] });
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
          : { label: nobody, disabled: true },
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
  // The family editor has the keyboard while it is open, and so has the Voice bar.
  if (editor.isOpen) {
    if (event.key === 'Escape') editor.close();
    return;
  }
  if (voiceBar.isOpen) {
    if (event.key === 'Escape') voiceBar.close();
    return;
  }
  // A tick box or a slider in a drawer keeps the keys that work it.
  const field = event.target instanceof HTMLInputElement ? event.target.type : '';
  if ((field === 'checkbox' && event.key === ' ') || (field === 'range' && /^(Arrow|Page|Home|End)/.test(event.key))) return;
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
      drawers.close();
      chronicle.toggle();
      break;
    case 'g':
    case 'G':
      drawers.toggle('goals');
      break;
    case 'b':
    case 'B':
      drawers.toggle('album');
      break;
    case 'p':
    case 'P':
      snap();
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
      else if (drawers.isOpen) drawers.close();
      else select(null);
      break;
    default:
      held.add(event.key);
      return;
  }
  event.preventDefault();
});
window.addEventListener('keyup', (event) => {
  if (voiceBar.isOpen || editor.isOpen || (event.key !== 'x' && event.key !== 'X')) return;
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

  // With everyone asleep, or out, the hours run fast until someone wakes or comes home.
  ticker.fastForward = hud.fastNight && sim.everyoneAsleep;
  // Time stands still while the family is being edited.
  const ticks = editor.isOpen ? 0 : ticker.advance(dt);
  for (let i = 0; i < ticks; i++) {
    sim.step();
    // Six in the morning: the game is kept, in a place of its own.
    if (sim.tick % TICKS_PER_DAY === 0 && prefs.autosave) keep('autosave');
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

/** What has happened since the last frame: alerts for what is worth one, and pictures of the big moments. */
let seenEvents = sim.eventCount;
const lastPhoto = new Map<EventKind, number>();
function watch(): void {
  const fresh = Math.min(sim.events.length, sim.eventCount - seenEvents);
  seenEvents = sim.eventCount;
  for (let i = sim.events.length - fresh; i < sim.events.length; i++) {
    const event: SimEvent = sim.events[i]!;
    if (prefs.alerts) {
      const alert = alertFor(event, prefs.marks);
      if (alert) toasts.push(alert);
    }
    if (!prefs.autoPhoto || !worthPhoto(event)) continue;
    // Only what can be seen: somebody at home, on the floor in view. And an album, not a film.
    const c = sim.characters[event.character]!;
    if (c.away || c.level !== view.level || sim.tick - (lastPhoto.get(event.kind) ?? -Infinity) < PHOTO_GAP_HOURS * TICKS_PER_GAME_HOUR) continue;
    lastPhoto.set(event.kind, sim.tick);
    takePhoto(event.text, c.id, { x: c.x, y: c.y }, event.tick);
  }
}

/** Draws one frame of everything: the view, and the page laid over it. */
function draw(dt: number): void {
  view.render(sim, ticker.fraction, dt);
  watch();
  toasts.update(dt);
  const hint = prefs.hints && sim.life ? nextHint(hintProgress(sim, pickedOnce)) : null;
  // Once the last one is done they are over for good: the game only remembers so much of what the Voice did.
  if (prefs.hints && sim.life && hint === null) {
    prefs.hints = false;
    savePrefs(store, prefs);
  }
  hints.show(hint);
  drawers.update();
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

// In development only, for poking at the game from the browser console: `household.sim.run(2000); household.draw(0.1)`.
if (import.meta.env.DEV) Object.assign(window, { household: { sim, view, ticker, hud, chronicle, voiceBar, drawers, editor, toasts, prefs, select, show, keep, draw: (dt = 0) => draw(dt) } });
