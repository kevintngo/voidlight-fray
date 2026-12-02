// The HUD: the spell bar and its cooldowns, the tooltip over it, the key hints, and
// the two panels that open over the game (the loadout, the pause menu). The bar is plain DOM, and a frame costs it
// next to nothing: each slot remembers what it last showed and is written to only when that changes.
import './ui.css';
import { Sound } from '../audio/sound';
import { LITE_ASK } from '../core/device';
import { Input } from '../core/input';
import { ABILITIES } from '../hero/abilities';
import { HEROES, type Hero } from '../hero/hero';
import { Loadout, SLOTS, SLOT_KEYS } from '../hero/loadout';
import { LEVELS, type Level } from '../world/level';
import { GLYPH } from './art';
import { el, html, key, leaveTo } from './dom';
import { makeLoadoutPanel } from './loadout-panel';
import { type Mode, type Panel, type PanelHost, seconds, slotOfKey } from './panel';
import { makePauseMenu } from './pause-menu';
import { flashSlot, makeSlot, shake, type SlotEl } from './slot';
import { FIXED } from './spell-notes';
import { Touch } from './touch';

/** A slot on the bar, and what it last showed. */
interface BarSlot extends SlotEl {
  id: string;
  /** the cooldown's whole length, seconds */
  total: number;
  /** it shows the seconds left, and marks coming ready */
  timed: boolean;
  cooling: boolean; pressed: boolean; step: number; text: string; tenths: boolean;
}

/** How finely a cooldown's sweep is stepped round the slot: a slot is redrawn only when it moves on a step. */
const SWEEP = 240, WARD = 160;

let hero: Hero | null = null;
let mode: Mode = 'play';
let root!: HTMLElement, tip!: HTMLElement, hints!: HTMLElement, taps!: HTMLElement;
const slots: BarSlot[] = [];
let attack!: BarSlot, jump!: BarSlot;
const tools: Partial<Record<Mode, HTMLElement>> = {};
const panels: Partial<Record<Mode, Panel>> = {};
/** seconds the key hints still have to show */
let hintT = 0;
/** the ward: how long it stood when raised, the slot that shows it, and the step of its arc last drawn */
let wardFull = 0, wardSlot: BarSlot | null = null, wardStep = -1;

function barSlot(id: string, keyLabel: string, small: boolean, timed: boolean): BarSlot {
  return { ...makeSlot(keyLabel, small), id, total: 1, timed, cooling: false, pressed: false, step: -1, text: '', tenths: false };
}

/** A cooldown on a slot: the sweep, the seconds, and the flash as it comes ready. */
function sweep(s: BarSlot, left: number): void {
  const on = left > 0.02;
  if (on !== s.cooling) {
    s.cooling = on; s.root.classList.toggle('cooling', on);
    if (!on) { s.step = -1; if (s.text) { s.text = ''; s.num.textContent = ''; } if (s.timed) flashSlot(s); }
  }
  if (!on) return;
  const step = Math.round((1 - left / s.total) * SWEEP);
  if (step !== s.step) { s.step = step; s.root.style.setProperty('--p', (step / SWEEP).toFixed(4)); }
  if (!s.timed) return;
  // whole seconds while there are many, tenths for the last three
  const tenths = left < 3, text = tenths ? left.toFixed(1) : String(Math.ceil(left));
  if (text === s.text) return;
  if (tenths !== s.tenths) { s.tenths = tenths; s.num.classList.toggle('tenths', tenths); }
  s.text = text; s.num.textContent = text;
}
function press(s: BarSlot, on: boolean): void {
  if (on !== s.pressed) { s.pressed = on; s.root.classList.toggle('cast', on); }
}
/** Asked for while it cools. */
function deny(s: BarSlot): void { shake(s.root); Sound.play('ui_deny', 1); }

/** The ward's time left, as an arc round the slot that raised it. */
function ward(h: Hero): void {
  const left = h.aegis;
  if (left > 0) { if (left > wardFull) wardFull = left; } else wardFull = 0;
  const i = left > 0 ? Loadout.slotOf('aegis') : -1, s = i >= 0 ? slots[i] : null;
  if (s !== wardSlot) { wardSlot?.root.classList.remove('warded'); s?.root.classList.add('warded'); wardSlot = s; wardStep = -1; }
  if (!s) return;
  const step = Math.round((left / wardFull) * WARD);
  if (step !== wardStep) { wardStep = step; s.root.style.setProperty('--w', (step / WARD).toFixed(4)); }
}

/** Show in a slot the spell the loadout now keeps there. */
function bind(i: number): void {
  const s = slots[i], ab = ABILITIES[Loadout.slots[i]];
  if (s.id === ab.id) return;
  s.id = ab.id; s.total = ab.cd; s.bind(ab.id, ab.hue);
  // what the slot showed belonged to the spell that has left it; the next frame draws the new one's state, without a flash
  s.cooling = s.pressed = s.tenths = false; s.step = -1; s.text = ''; s.num.textContent = '';
  s.root.classList.remove('cooling', 'cast'); s.num.classList.remove('tenths');
}

interface TipText { name: string; blurb: string; hue: string; cd: number; keys: readonly string[] }
function showTip(over: HTMLElement, t: TipText): void {
  if (Touch.on) return;            // a thumb on a slot is a press, not a question
  tip.style.setProperty('--hue', t.hue);
  tip.replaceChildren(
    el('h4', '', t.name), el('p', '', t.blurb),
    el('div', 'meta cap', ...(t.cd > 0 ? [html(GLYPH.clock), el('b', '', seconds(t.cd))] : []), ...t.keys.map(key)),
  );
  // over the slot, but never off the side of the window
  const r = over.getBoundingClientRect(), half = tip.offsetWidth / 2 + 8;
  tip.style.left = Math.round(Math.max(half, Math.min(window.innerWidth - half, r.left + r.width / 2))) + 'px';
  tip.classList.add('on');
}
function hideTip(): void { tip.classList.remove('on'); }

function showHints(on: boolean, forSeconds = Infinity): void { hintT = on ? forSeconds : 0; hints.classList.toggle('off', !on); taps.classList.toggle('off', !on); }

function setMode(m: Mode): void {
  if (m === mode) return;
  mode = m;
  Hud.modal = m !== 'play';
  Input.locked = Hud.modal; if (Hud.modal) Input.release();
  document.body.classList.toggle('held', Hud.modal); root.classList.toggle('held', Hud.modal);
  for (const k of ['loadout', 'pause'] as const) { panels[k]!.show(m === k); tools[k]!.classList.toggle('on', m === k); }
  hideTip();
  Sound.play(m === 'play' ? 'ui_close' : 'ui_open', 1);
  // nothing pressed while the panel was up is owed to the game
  if (m === 'play') { for (const k in Input.tap) Input.tap[k] = false; Input.castSlot = 0; Input.lmb = Input.rmb = false; }
}

function onKey(e: KeyboardEvent): void {
  const h = hero;
  if (!h || e.ctrlKey || e.metaKey || e.altKey) return;
  if (mode === 'play') {
    if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) setMode('loadout'); }
    else if (e.code === 'Escape') { if (!e.repeat) setMode('pause'); }
    else if (e.code === 'KeyH') { if (!e.repeat) showHints(hints.classList.contains('off')); }
    else if (!e.repeat) {
      // a spell asked for while it cools says no (but not the one being cast this moment: that press was the cast)
      const i = slotOfKey(e.code);
      if (i >= 0 && h.cdOf(slots[i].id) > 0.05 && h.ab?.id !== slots[i].id) deny(slots[i]);
    }
    return;
  }
  // a panel is open: the game hears none of this
  e.stopImmediatePropagation();
  if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) setMode(mode === 'loadout' ? 'play' : 'loadout'); }
  else if (e.code === 'Escape') { if (!e.repeat) setMode('play'); }
  else if (panels[mode]!.key(e)) e.preventDefault();
}

function build(h: Hero, level: Level): void {
  root = el('div', 'ui'); root.id = 'hud';

  attack = barSlot('attack', 'LMB', true, false); attack.bind('attack', '#cfe0ff');
  jump = barSlot('jump', 'Space', true, false); jump.bind('jump', '#bcd9ff');
  const bar = el('div', 'bar', el('i', 'rail plate', el('b')), attack.root, jump.root, el('i', 'sep'));
  for (let i = 0; i < SLOTS; i++) {
    const s = barSlot('', SLOT_KEYS[i].label, false, true);
    slots.push(s); bind(i); bar.append(s.root);
    s.root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || mode !== 'play' || e.pointerType === 'touch') return;      // (a thumb casts as it lifts: touch.ts)
      e.preventDefault();
      if (h.cdOf(s.id) > 0.05) deny(s); else Input.castSlot = i + 1;
    });
    s.root.addEventListener('pointerenter', () => { const ab = ABILITIES[s.id]; showTip(s.root, { name: ab.name, blurb: ab.blurb, hue: ab.hue, cd: ab.cd, keys: [SLOT_KEYS[i].label, String(i + 1)] }); });
    s.root.addEventListener('pointerleave', hideTip);
  }
  attack.root.addEventListener('pointerdown', (e) => { if (e.button === 0 && mode === 'play' && e.pointerType !== 'touch') { e.preventDefault(); Input.tap.atk = true; } });
  jump.root.addEventListener('pointerdown', (e) => { if (e.button === 0 && mode === 'play' && e.pointerType !== 'touch') { e.preventDefault(); Input.tap.jump = true; } });
  attack.root.addEventListener('pointerenter', () => showTip(attack.root, { ...FIXED.attack, hue: '#cfe0ff', cd: 0 }));
  jump.root.addEventListener('pointerenter', () => showTip(jump.root, { ...FIXED.jump, hue: '#bcd9ff', cd: 0 }));
  attack.root.addEventListener('pointerleave', hideTip); jump.root.addEventListener('pointerleave', hideTip);

  const tool = (m: 'loadout' | 'pause', keyLabel: string, name: string, blurb: string): HTMLElement => {
    const b = el('button', 'tool tool-' + m, el('i'), html(GLYPH[m === 'pause' ? 'menu' : 'loadout']), key(keyLabel));
    b.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); setMode(mode === m ? 'play' : m); } });
    b.addEventListener('pointerenter', () => { if (mode === 'play') showTip(b, { name, blurb, hue: 'var(--ember-hi)', cd: 0, keys: [keyLabel] }); });
    b.addEventListener('pointerleave', hideTip);
    tools[m] = b;
    return b;
  };
  bar.append(el('i', 'sep'), tool('loadout', 'Tab', 'Loadout', 'Change which six of the ten spells you carry. The world waits while you choose.'), tool('pause', 'Esc', 'Menu', 'Pause. Switch hero or level, or go back to the title.'));
  bar.addEventListener('contextmenu', (e) => e.preventDefault());

  tip = el('div', 'tip plate');
  const hint = (label: string, ...keys: string[]): HTMLElement => el('span', 'cap', label, ...keys.map(key));
  hints = el('div', 'hints',
    hint('Move', 'W', 'A', 'S', 'D'), hint('Jump', 'Space'), hint('Strike', 'LMB'), hint('Camera', 'hold RMB'), hint('Spells', ...SLOT_KEYS.map((k) => k.label)),
    hint('Loadout', 'Tab'), hint('Menu', 'Esc'), hint('Keys', 'H'));
  // the same, said for thumbs
  const say = (what: string, how: string): HTMLElement => el('span', 'cap', el('b', '', what), how);
  taps = el('div', 'hints taps', say('Tap', 'a spell: nearest enemy'), say('Drag', 'a spell: aim it'), say('Hold', 'strike'), say('Pinch', 'zoom'));

  root.append(hints, taps, bar, tip);
  document.body.append(root);
  Touch.init({
    hero: h, root, attack: attack.root, jump: jump.root, slots: slots.map((s) => s.root),
    playing: () => mode === 'play',
    spell: (i) => ({ id: slots[i].id, hue: ABILITIES[slots[i].id].hue }),
    deny: (i) => deny(slots[i]),
  });
  Touch.onMode(hideTip);

  const after = <T extends { id: string }>(all: Record<string, T>, id: string): T => { const ids = Object.keys(all); return all[ids[(ids.indexOf(id) + 1) % ids.length]]; };
  const host: PanelHost = {
    hero: h, level, nextHero: after(HEROES, h.kind.id), nextLevel: after(LEVELS, level.id), barSlots: slots,
    open: setMode,
    go(where) {
      if (where === 'title') leaveTo(location.pathname);
      else leaveTo(`?level=${where === 'level' ? host.nextLevel.id : level.id}&hero=${where === 'hero' ? host.nextHero.id : h.kind.id}${LITE_ASK}`);
    },
  };
  panels.loadout = makeLoadoutPanel(host);
  panels.pause = makePauseMenu(host);
}

export const Hud = {
  /** a panel is open over the game: the world holds still and takes no input */
  modal: false,
  /** Once, when the level is ready to play. */
  init(h: Hero, level: Level): void {
    if (hero) return;
    hero = h;
    build(h, level);
    Loadout.onChange(() => { for (let i = 0; i < SLOTS; i++) bind(i); });
    // ahead of the game's own listener, so that keys pressed in a panel never reach it
    window.addEventListener('keydown', onKey, true);
    showHints(true, 9);
  },
  /** Every frame, with real seconds. */
  update(dt: number): void {
    const h = hero;
    if (!h) return;
    const casting = h.state === 'cast' && h.ab ? h.ab.id : '';
    for (let i = 0; i < SLOTS; i++) { const s = slots[i]; sweep(s, h.cdOf(s.id)); press(s, s.id === casting); }
    press(jump, h.air);
    press(attack, h.state === 'attack');
    ward(h);
    Touch.update();
    if (hintT > 0 && hintT !== Infinity && mode === 'play' && (hintT -= dt) <= 0) showHints(false);
  },
};
