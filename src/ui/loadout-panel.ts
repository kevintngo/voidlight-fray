// The loadout panel: all ten spells as cards, the six carried as a row of sockets, and a large look at the one
// chosen. A spell goes into a socket three ways: dragged there (onto the panel's sockets or the bar's own slots),
// clicked and then the socket clicked, or pointed at while the slot's key is pressed. The loadout module does the
// swap and keeps it; this draws the change.
import { Sound } from '../audio/sound';
import { ABILITIES, ALL } from '../hero/abilities';
import { Loadout, SLOTS, SLOT_KEYS } from '../hero/loadout';
import { GLYPH, HARMS, iconUrl } from './art';
import { el, html, key } from './dom';
import { makeVeil, type Panel, type PanelHost, seconds, slotOfKey } from './panel';
import { flashSlot, makeSlot, shake, type SlotEl } from './slot';
import { NOTES } from './spell-notes';
import { Touch } from './touch';

interface Card { root: HTMLElement; ico: HTMLElement; slot: HTMLElement }
interface Socket { root: HTMLElement; slot: SlotEl; name: HTMLElement }
/** A spell picked up by the pointer: a click until it has moved, then a drag. */
interface Grab {
  id: string; src: HTMLElement; srcIco: HTMLElement;
  /** the socket it was picked out of, or -1 from a card */
  from: number;
  x0: number; y0: number; moved: boolean;
  ghost: HTMLElement | null; half: number; rects: DOMRect[];
  /** the socket it is held over, or -1; and whether that is the bar's slot rather than the panel's */
  hot: number; hotBar: boolean;
}

const MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};

/** The picture of a spell on its own, free of the page: what flies between sockets and rides under the pointer. */
function flyer(id: string, size: number): HTMLElement {
  const f = el('i', 'fly');
  f.style.width = f.style.height = size + 'px';
  f.style.backgroundImage = `url("${iconUrl(id)}")`;
  document.body.append(f);
  return f;
}
/** Send a spell's picture from one place on the screen to another. */
function fly(id: string, from: DOMRect, to: DOMRect, ms: number, done?: () => void, fade = false): void {
  const f = flyer(id, to.width);
  const at = (r: DOMRect): string => `translate(${r.left + (r.width - to.width) / 2}px, ${r.top + (r.height - to.height) / 2}px) scale(${r.width / to.width})`;
  f.animate([{ transform: at(from), opacity: 1 }, { transform: at(to), opacity: fade ? 0.15 : 1 }], { duration: ms, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)' })
    .onfinish = () => { f.remove(); done?.(); };
}

/** What a slot is called where a spell says which one carries it: its key, or under thumbs (which have no keys) its place in the row. */
const tagOf = (slot: number): string => (Touch.on ? String(slot + 1) : SLOT_KEYS[slot].label);

export function makeLoadoutPanel(host: PanelHost): Panel {
  const cards = new Map<string, Card>(), sockets: Socket[] = [];
  let open = false, selected = Loadout.slots[0], armed = false, hover: string | null = null, grab: Grab | null = null;
  /** what the preview last showed: the spell, and the slot it was in */
  let shownId = '', shownAt = -2;

  // ---- the ten cards
  const grid = el('div', 'grid');
  for (const ab of ALL) {
    const ico = el('i', 'ico'), slot = key(''), root = el('div', 'card',
      el('span', 'art', el('i', 'rim'), ico, el('i', 'glass')),
      el('h5', '', ab.name), el('p', '', ab.blurb),
      el('span', 'foot', el('span', 'cd', html(GLYPH.clock), seconds(ab.cd)), slot));
    slot.classList.add('in');
    root.style.setProperty('--hue', ab.hue);
    ico.style.backgroundImage = `url("${iconUrl(ab.id)}"), radial-gradient(circle at 50% 56%, color-mix(in srgb, ${ab.hue} 50%, #000), #07080c 72%)`;
    root.addEventListener('pointerdown', (e) => take(e, ab.id, root, ico, -1));
    root.addEventListener('pointerenter', () => point(ab.id));
    root.addEventListener('pointerleave', () => point(null));
    cards.set(ab.id, { root, ico, slot });
    grid.append(root);
  }

  // ---- the six sockets
  const row = el('div', 'sockets');
  for (let i = 0; i < SLOTS; i++) {
    const slot = makeSlot(SLOT_KEYS[i].label), name = el('span'), root = el('div', 'socket', slot.root, name);
    root.addEventListener('pointerdown', (e) => take(e, Loadout.slots[i], root, slot.ico, i));
    root.addEventListener('pointerenter', () => point(Loadout.slots[i]));
    root.addEventListener('pointerleave', () => point(null));
    sockets.push({ root, slot, name });
    row.append(root);
    // the bar's own slot is the same socket, seen from the game
    const bar = host.barSlots[i];
    bar.root.addEventListener('pointerdown', (e) => { if (open) take(e, Loadout.slots[i], bar.root, bar.ico, i); });
  }

  // ---- the one looked at
  const big = el('i', 'ico'), title = el('h3'), harm = el('span', 'harm'), cd = el('b'), text = el('p'), where = el('div', 'where cap');
  const preview = el('aside', 'preview',
    el('div', 'big', el('i', 'rim'), big, el('i', 'glass')), title,
    el('div', 'facts cap', harm, el('span', '', html(GLYPH.clock), 'Cooldown', cd)),
    el('div', 'stitch'), text, where);

  const how = el('div', 'how cap');
  const leave = (label: string, to: string, where: 'hero' | 'level' | 'title'): HTMLElement => {
    const b = el('button', 'link', label, ...(to ? [el('em', '', to)] : []));
    b.addEventListener('click', () => { Sound.play('ui_pick', 1); host.go(where); });
    return b;
  };
  const close = el('button', 'link', 'Close', key('Tab'));
  close.addEventListener('click', () => host.open('play'));
  const panel = el('section', 'plate loadout',
    el('header', '', el('h2', '', 'Loadout'), el('span', 'cap', `${SLOTS} carried of ${ALL.length}`), close),
    el('div', 'stitch'),
    el('div', 'body',
      el('div', 'left', grid, el('div', 'carried-row', el('div', 'rule cap', el('b', '', 'Carried'), el('i', 'ln')), row)),
      preview),
    el('div', 'stitch'),
    el('footer', '', how, el('div', 'go', leave('Hero', host.nextHero.name, 'hero'), ...(host.nextLevel.id !== host.level.id ? [leave('Level', host.nextLevel.name, 'level')] : []), leave('Title', '', 'title'))));
  const veil = makeVeil(host, '', panel);

  /** What the cards and sockets say about the loadout as it stands. */
  function render(): void {
    for (const [id, c] of cards) {
      const at = Loadout.slotOf(id);
      c.root.classList.toggle('carried', at >= 0);
      c.slot.textContent = at >= 0 ? tagOf(at) : '';
    }
    for (let i = 0; i < SLOTS; i++) {
      const ab = ABILITIES[Loadout.slots[i]];
      sockets[i].slot.bind(ab.id, ab.hue); sockets[i].name.textContent = ab.name;
    }
    shownAt = -2; look();
  }
  /** The preview: the spell under the pointer, else the one chosen. */
  function look(): void {
    const id = hover ?? selected, at = Loadout.slotOf(id);
    if (id !== shownId) {
      const ab = ABILITIES[id], note = NOTES[id], h = note ? HARMS[note.harm] : null;
      shownId = id; shownAt = -2;
      preview.style.setProperty('--hue', ab.hue);
      // the small picture is already in hand, and stands in until the large one has come
      big.style.backgroundImage = `url("${iconUrl(id, true)}"), url("${iconUrl(id)}")`;
      big.animate([{ opacity: 0.25, filter: 'brightness(1.7)' }, { opacity: 1, filter: 'brightness(1)' }], { duration: 220, easing: 'ease-out' });
      title.textContent = ab.name; text.textContent = note?.text ?? ab.blurb; cd.textContent = seconds(ab.cd);
      harm.replaceChildren(...(h ? [html(h.glyph), el('b', '', h.name)] : []));
      harm.style.setProperty('--harm', h?.hue ?? '');
    }
    if (at === shownAt) return;
    shownAt = at;
    where.classList.toggle('yes', at >= 0);
    where.replaceChildren(...(at >= 0 ? ['Carried in', key(tagOf(at))] : ['Not carried']));
  }
  /** The line that says what can be done next. */
  function prompt(): void {
    panel.classList.toggle('arming', armed);
    panel.style.setProperty('--hue', ABILITIES[selected].hue);
    if (Touch.on) how.replaceChildren(...(armed ? [el('b', '', 'Tap a slot for'), el('em', '', ABILITIES[selected].name)] : [el('b', '', 'Tap'), 'a spell, then a slot']));
    else if (armed) how.replaceChildren(el('b', '', 'Choose a slot for'), el('em', '', ABILITIES[selected].name), el('i'), el('b', '', 'or press'), ...SLOT_KEYS.map((k) => key(k.label)));
    else how.replaceChildren(el('b', '', 'Drag'), 'a spell onto a slot', el('i'), el('b', '', 'Click'), 'it, then a slot', el('i'), el('b', '', 'Point'), 'at it and press', ...SLOT_KEYS.map((k) => key(k.label)));
  }
  function select(id: string, arm: boolean): void {
    if (id !== selected) { cards.get(selected)!.root.classList.remove('sel', 'armed'); selected = id; }
    armed = arm;
    const c = cards.get(id)!.root;
    c.classList.add('sel'); c.classList.toggle('armed', arm);
    prompt(); look();
  }
  function point(id: string | null): void {
    if (grab?.moved) return;
    if (id && id !== hover) Sound.play('ui_hover', 0.5);
    hover = id; look();
  }

  /** Put a spell in a socket, and show it going: from where it was (or `from`), with the one it displaces going the other way. */
  function place(slot: number, id: string, from?: DOMRect, onBar = false): void {
    const prev = Loadout.slots[slot], target = (onBar ? host.barSlots : sockets.map((s) => s.slot))[slot];
    if (prev === id) { shake(target.root); Sound.play('ui_deny', 1); return; }
    const was = Loadout.slotOf(id), dst = target.ico.getBoundingClientRect();
    const src = from ?? (was >= 0 ? sockets[was].slot.ico : cards.get(id)!.ico).getBoundingClientRect();
    Loadout.set(slot, id);          // the cards, the sockets and the bar all redraw on its change
    land(id, src, slot, onBar);
    // the one that was here crosses to the socket the new one left, or goes home to its card
    if (was >= 0) land(prev, dst, was, onBar);
    else fly(prev, dst, cards.get(prev)!.ico.getBoundingClientRect(), 340, undefined, true);
    select(id, false);
    Sound.play('ui_swap', 1);
  }
  /** A spell arrives in a slot: its picture crosses to it, and the socket and the bar's slot both ring. */
  function land(id: string, from: DOMRect, slot: number, onBar: boolean): void {
    const s = sockets[slot].slot, b = host.barSlots[slot], to = onBar ? b : s;
    to.root.classList.add('await');
    fly(id, from, to.ico.getBoundingClientRect(), 300, () => { to.root.classList.remove('await'); flashSlot(s); flashSlot(b); });
  }

  function take(e: PointerEvent, id: string, src: HTMLElement, srcIco: HTMLElement, from: number): void {
    if (e.button !== 0 || !open || grab) return;
    e.preventDefault();
    grab = { id, src, srcIco, from, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, half: 0, rects: [], hot: -1, hotBar: false };
    src.setPointerCapture(e.pointerId);
  }
  function heat(slot: number, on: boolean): void {
    if (slot < 0) return;
    sockets[slot].slot.root.classList.toggle('hot', on); host.barSlots[slot].root.classList.toggle('hot', on);
  }
  function drag(e: PointerEvent): void {
    const g = grab;
    if (!g) return;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 6) return;
      g.moved = true;
      // where it may be let go: the six sockets, and the bar's six slots below them
      g.rects = [...sockets.map((s) => s.slot.root.getBoundingClientRect()), ...host.barSlots.map((s) => s.root.getBoundingClientRect())];
      g.half = g.rects[0].width / 2;
      g.ghost = flyer(g.id, g.half * 2); g.ghost.classList.add('ghost');
      g.src.classList.add('lift');
      hover = null; select(g.id, false);
      Sound.play('ui_pick', 1);
    }
    g.ghost!.style.transform = `translate(${e.clientX - g.half}px, ${e.clientY - g.half}px) scale(1.1)`;
    let hot = -1;
    for (let i = 0; i < g.rects.length && hot < 0; i++) { const r = g.rects[i]; if (r.width > 0 && e.clientX > r.left - 10 && e.clientX < r.right + 10 && e.clientY > r.top - 10 && e.clientY < r.bottom + 14) { hot = i % SLOTS; g.hotBar = i >= SLOTS; } }
    if (hot !== g.hot) { heat(g.hot, false); heat(hot, true); g.hot = hot; if (hot >= 0) Sound.play('ui_hover', 0.7); }
  }
  function release(cancel: boolean): void {
    const g = grab;
    if (!g) return;
    grab = null;
    if (!g.moved) {
      if (cancel) return;
      // a click. On a card: choose it, ready to be placed. On a socket: place what is ready, or pick up what it holds.
      if (g.from >= 0 && armed && selected !== Loadout.slots[g.from]) place(g.from, selected);
      else { const arm = !(armed && selected === g.id); select(g.id, arm); Sound.play('ui_pick', 1); }
      return;
    }
    heat(g.hot, false); g.src.classList.remove('lift');
    const at = g.ghost!.getBoundingClientRect();
    g.ghost!.remove();
    if (!cancel && g.hot >= 0 && Loadout.slots[g.hot] !== g.id) place(g.hot, g.id, at, g.hotBar);
    else fly(g.id, at, g.srcIco.getBoundingClientRect(), 200);
  }
  window.addEventListener('pointermove', drag);
  window.addEventListener('pointerup', () => release(false));
  window.addEventListener('pointercancel', () => release(true));

  Loadout.onChange(() => { if (open) render(); });

  return {
    show(on) {
      if (on === open) return;
      open = on;
      veil.classList.toggle('on', on);
      if (on) { hover = null; render(); select(selected, false); }          // (select() writes the prompt, in the words of the hand that opened it)
      else { release(true); for (const c of cards.values()) c.root.classList.remove('sel', 'armed'); armed = false; }
    },
    key(e) {
      const n = slotOfKey(e.code);
      if (n >= 0) { if (!e.repeat) place(n, hover ?? selected); return true; }
      const m = MOVES[e.code];
      if (m) {
        // through the cards as they are laid out
        const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length, i = ALL.findIndex((a) => a.id === selected);
        const j = i + m[0] + m[1] * cols;
        if (j >= 0 && j < ALL.length && (m[0] === 0 || Math.floor(j / cols) === Math.floor(i / cols))) { hover = null; select(ALL[j].id, false); Sound.play('ui_hover', 0.5); }
        return true;
      }
      if (e.code === 'Enter' || e.code === 'Space') { if (!e.repeat) select(selected, !armed); return true; }
      return false;
    },
  };
}
