// The title screen: the place, and who goes into it. Pick a hero and go in (were there more places than one, they
// would be picked here too). It is up while the game downloads behind it, so it is made of nothing but DOM and a few
// pictures of its own.
import './ui.css';
import { Sound } from '../audio/sound';
import type { HeroKind } from '../hero/hero';
import { SLOT_KEYS } from '../hero/loadout';
import type { Level } from '../world/level';
import { heroArt, levelArt } from './art';
import { el, key } from './dom';
import './touch';

export interface TitleChoice { level: string; hero: string }

/** The two lights of each place: what its card is painted in if its picture is missing, and the thread along its foot. */
const PLACE_HUES: Record<string, [string, string]> = { fray: ['#35d6b6', '#7f9cff'] };

function picture(cls: string, src: string): HTMLElement {
  const img = new Image();
  img.alt = ''; img.decoding = 'async'; img.draggable = false;
  img.onerror = () => img.remove();
  img.src = src;
  return el('i', cls, img);
}

export const Title = {
  /** Show the screen over the page and resolve with what was picked. `last` is what was picked the time before. */
  show(levels: Level[], heroes: HeroKind[], last: Partial<TitleChoice> = {}): Promise<TitleChoice> {
    return new Promise((done) => {
      // what is chosen in each group, and the group the keys are working in: the levels, the heroes, the way in
      const pick = [Math.max(0, levels.findIndex((l) => l.id === last.level)), Math.max(0, heroes.findIndex((h) => h.id === last.hero))];
      // (one place is not a choice: its card is a picture of where this is, and the keys start among the heroes)
      const lo = levels.length > 1 ? 0 : 1;
      let group = lo;

      const levelCards = levels.map((l, i) => {
        const [a, b] = PLACE_HUES[l.id] ?? ['#c8752c', '#4b5d85'];
        const c = el('button', 'place', picture('pic', levelArt(l.id)), el('i', 'shade'), el('span', 'idx cap', lo ? 'The place' : String(i + 1).padStart(2, '0')),
          el('span', 'txt', el('b', '', l.name), el('em', '', l.blurb)), ...(lo ? [] : [el('span', 'chosen cap', 'Chosen')]), el('i', 'thread'));
        if (lo) c.classList.add('only');
        c.style.setProperty('--a', a); c.style.setProperty('--b', b);
        return c;
      });
      const heroCards = heroes.map((h) => {
        const c = el('button', 'champ', picture('por', heroArt(h.id)), el('span', 'txt', el('b', '', h.name), el('em', '', h.blurb)), el('i', 'thread'));
        c.style.setProperty('--glow', `rgb(${h.glow.map((v) => Math.round(v * 255)).join(' ')})`);
        return c;
      });
      const cards = [levelCards, heroCards];
      const arrows = (): HTMLElement => el('span', 'keys', key('←'), key('→'));
      const sections = [
        el('section', 'pick levels', ...(lo ? [] : [el('div', 'rule cap', el('b', '', 'Level'), el('i', 'ln'), arrows())]), el('div', 'cards', ...levelCards)),
        el('section', 'pick heroes', el('div', 'rule cap', el('b', '', 'Hero'), el('i', 'ln'), arrows()), el('div', 'cards', ...heroCards)),
      ];

      const going = el('small'), enter = el('button', 'enter plate', el('b', '', 'Enter'), going, key('↵'));
      const legend = (label: string, ...keys: string[]): HTMLElement => el('span', 'cap', ...keys.map(key), el('b', '', label));
      const root = el('div', 'ui title', el('i', 'weave'), el('div', 'col',
        el('header', 'head',
          el('h1', '', 'Void', el('b', '', 'light')), el('span', 'sandbox cap', 'The Fray'),
          el('p', 'note', 'Open ground under a storm, and everything that lives on it is large. Choose who goes in; six of ten spells go with you, and ',
            el('span', 'kb', 'Tab swaps them'), el('span', 'th', 'the button in the top corner swaps them'), ' at any time.')),
        ...sections,
        el('footer', 'foot', el('div', 'stitch'),
          el('div', 'legend',
            legend('Move', 'W', 'A', 'S', 'D'), legend('Jump', 'Space'), legend('Strike', 'LMB'), legend('Camera', 'hold RMB'),
            legend('Spells', ...SLOT_KEYS.map((k) => k.label)), legend('Loadout', 'Tab'), legend('Menu', 'Esc')),
          enter)));

      const paint = (): void => {
        cards.forEach((set, g) => { set.forEach((c, i) => c.classList.toggle('sel', i === pick[g] && g >= lo)); sections[g].classList.toggle('focus', g === group); });
        enter.classList.toggle('focus', group === 2);
        going.textContent = `${levels[pick[0]].name} · ${heroes[pick[1]].name}`;
      };
      let gone = false;
      const go = (): void => {
        if (gone) return;
        gone = true;
        window.removeEventListener('keydown', onKey, true);
        Sound.play('ui_open', 1);
        root.classList.add('out');
        setTimeout(() => root.remove(), 450);
        done({ level: levels[pick[0]].id, hero: heroes[pick[1]].id });
      };
      const choose = (g: number, i: number, sound: string): void => {
        const n = cards[g].length;
        group = g; pick[g] = (i + n) % n;
        Sound.play(sound, sound === 'ui_hover' ? 0.6 : 1);
        paint();
      };
      const onKey = (e: KeyboardEvent): void => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const c = e.code, side = c === 'ArrowLeft' || c === 'KeyA' ? -1 : c === 'ArrowRight' || c === 'KeyD' ? 1 : 0;
        const turn = c === 'ArrowUp' || c === 'KeyW' ? -1 : c === 'ArrowDown' || c === 'KeyS' ? 1 : 0;
        if (side) { if (group < 2) choose(group, pick[group] + side, 'ui_hover'); }
        else if (turn) { group = Math.max(lo, Math.min(2, group + turn)); Sound.play('ui_hover', 0.6); paint(); }
        else if (c === 'Tab') { const n = 3 - lo; group = lo + ((group - lo + (e.shiftKey ? n - 1 : 1)) % n); Sound.play('ui_hover', 0.6); paint(); }
        else if (c === 'Enter' || c === 'NumpadEnter' || c === 'Space') { if (!e.repeat) go(); }
        else return;
        e.preventDefault();
      };

      cards.forEach((set, g) => set.forEach((c, i) => {
        if (g >= lo) { c.addEventListener('pointerdown', (e) => { if (e.button === 0) choose(g, i, 'ui_pick'); }); c.addEventListener('dblclick', go); }
        // a button that kept the keyboard's focus would answer Enter and Space itself
        c.tabIndex = -1;
      }));
      enter.tabIndex = -1;
      enter.addEventListener('click', go);
      enter.addEventListener('pointerenter', () => Sound.play('ui_hover', 0.6));
      root.addEventListener('contextmenu', (e) => e.preventDefault());
      window.addEventListener('keydown', onKey, true);
      paint();
      document.body.append(root);
    });
  },
};
