// The six spells carried: which spell each slot holds. Kept between visits; the HUD changes it.
import { ABILITIES, ALL } from './abilities';

export const SLOTS = 6;
/** What each slot is cast with, for the HUD: the key's label and its KeyboardEvent.code. */
export const SLOT_KEYS: ReadonlyArray<{ label: string; code: string }> = [
  { label: 'Q', code: 'KeyQ' }, { label: 'E', code: 'KeyE' }, { label: 'R', code: 'KeyR' },
  { label: 'F', code: 'KeyF' }, { label: 'C', code: 'KeyC' }, { label: 'V', code: 'KeyV' },
];
const STORE = 'voidlight-fray.loadout';
const DEFAULT = ['skybreak', 'faultline', 'singularity', 'tempest', 'riftblade', 'maelstrom'];
const listeners: Array<() => void> = [];

function read(): string[] {
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { /* nothing kept */ }
  const s = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string' && !!ABILITIES[id]) : [];
  const out: string[] = [];
  for (let i = 0; i < SLOTS; i++) out.push(s[i] && !out.includes(s[i]) ? s[i] : (DEFAULT.find((id) => !out.includes(id) && !s.includes(id)) ?? ALL.find((a) => !out.includes(a.id))!.id));
  return out;
}

export const Loadout = {
  slots: read(),
  /** Put a spell in a slot. If it is already carried in another slot, the two swap. */
  set(slot: number, id: string): void {
    if (!ABILITIES[id] || slot < 0 || slot >= SLOTS || this.slots[slot] === id) return;
    const at = this.slots.indexOf(id);
    if (at >= 0) this.slots[at] = this.slots[slot];
    this.slots[slot] = id;
    try { localStorage.setItem(STORE, JSON.stringify(this.slots)); } catch { /* private window */ }
    for (const fn of listeners) fn();
  },
  /** The slot a spell is carried in, or -1. */
  slotOf(id: string): number { return this.slots.indexOf(id); },
  onChange(fn: () => void): void { listeners.push(fn); },
};
