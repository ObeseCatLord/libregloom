// The GM's draw: wherever the host resolves a draw (a modifier card for an attack, a monster group's ability card, the discard a short
// rest loses) the default is "random", drawn when the batch is committed, with an override to name a specific card.
//
// The UI is not settled, so there are three variants and flight mode switches between them (`?draw=fan|deck|ghost`, the switch row
// that shows in flight mode, or a bench state's `draw` flag):
//   fan    the cards still to be drawn as a fanned row, with a Random button in front;
//   deck   a deck widget (the stack and its count) with a "pick..." menu;
//   ghost  a staged ghost card: face-down for a random draw, a click rolls it, and a rolled or named card can be rerolled or swapped.
// All three speak the same small contract (`DrawPickerSpec`), so the page wires one and tries the others.
import { h, button } from './dom';

export type DrawVariant = 'fan' | 'deck' | 'ghost';
export const DRAW_VARIANTS: readonly DrawVariant[] = ['fan', 'deck', 'ghost'];

export interface DrawOption {
  /** What the host names (a card key, an id). */
  id: string;
  /** Plain words, for the menu and the label under a card. */
  label: string;
  /** How many of this card are left (a modifier deck holds several of one). */
  count?: number;
  /** The card's face; without it the label shows as a chip. */
  face?: () => HTMLElement;
}
export interface DrawPickerSpec {
  /** What is being drawn ("Modifier card", "Ability card", "Card lost"). */
  title: string;
  /** What is left to draw. */
  options: readonly DrawOption[];
  /** '' is random (drawn when the batch is committed); otherwise the id of the named card. */
  value: string;
  onChange(value: string): void;
  /** The line under the picker when the draw is left random. */
  randomNote?: string;
  /** A short id for tests and the flight's notes. */
  key: string;
}

const KEY = 'libregloom-draw-variant';
let chosen: DrawVariant | null = null;
const isVariant = (v: unknown): v is DrawVariant => DRAW_VARIANTS.includes(v as DrawVariant);
/** The variant in use: the query or hash (`draw=ghost`), what the flight switch kept, else the fan. */
export function drawVariant(): DrawVariant {
  if (chosen) return chosen;
  const asked = new URLSearchParams(location.search).get('draw') ?? new URLSearchParams(location.hash.slice(1)).get('draw');
  if (isVariant(asked)) return asked;
  try { const kept = localStorage.getItem(KEY); if (isVariant(kept)) return kept; } catch { /* no storage */ }
  return 'fan';
}
export function setDrawVariant(v: DrawVariant) { chosen = v; try { localStorage.setItem(KEY, v); } catch { /* no storage */ } }
/** Flight mode shows the switch beside each picker. */
const inFlight = () => /flight=1/.test(location.hash) || new URLSearchParams(location.search).has('drawSwitch');

const total = (options: readonly DrawOption[]) => options.reduce((n, o) => n + (o.count ?? 1), 0);
const faceOf = (o: DrawOption, className = '') => {
  const face = o.face ? o.face() : h('span', { className: 'draw-chip-text', textContent: o.label });
  face.classList.add('draw-face');
  if (className) face.classList.add(className);
  return face;
};
const nameOf = (spec: DrawPickerSpec) => spec.options.find(o => o.id === spec.value)?.label ?? '';

/** The variant row, shown in flight mode so the three can be tried against the same draw. */
function switcher(spec: DrawPickerSpec, repaint: () => void) {
  const now = drawVariant();
  return h('div', { className: 'draw-switch', role: 'group', aria: { label: 'Draw picker variant (flight)' } },
    h('span', { className: 'draw-switch-label', textContent: 'Variant' }),
    ...DRAW_VARIANTS.map(v => button(v, () => { setDrawVariant(v); repaint(); }, { className: `mini${v === now ? ' on' : ''}`, aria: { pressed: String(v === now), label: `${v} picker` } })));
}

// ---- variant 1: a fanned row of what is left, and a Random button ---------------------------------------------------
function fan(spec: DrawPickerSpec): HTMLElement {
  const random = spec.value === '';
  const n = spec.options.length;
  const spread = (i: number) => (n > 1 ? (i / (n - 1) - .5) * 2 : 0);
  return h('div', { className: 'draw-fan' },
    button(random ? 'Random ✓' : 'Random', () => spec.onChange(''), { className: `draw-random${random ? ' on' : ''}`, aria: { pressed: String(random), label: `${spec.title}: random, drawn at commit` }, title: 'Drawn when you commit' }),
    h('div', { className: 'draw-cards', role: 'listbox', aria: { label: `${spec.title}: cards left` } },
      ...spec.options.map((o, i) => h('button', { type: 'button', className: `draw-card${spec.value === o.id ? ' picked' : ''}`, role: 'option',
        aria: { selected: String(spec.value === o.id), label: `${o.label}${o.count && o.count > 1 ? `, ${o.count} left` : ''}` }, data: { id: o.id }, title: `${o.label}${o.count && o.count > 1 ? ` (${o.count} left)` : ''}`,
        onclick: () => spec.onChange(spec.value === o.id ? '' : o.id) } as Partial<HTMLButtonElement>,
        faceOf(o), o.count && o.count > 1 ? h('sub', { className: 'draw-n', textContent: `×${o.count}` }) : null)).map((el, i) => { el.style.setProperty('--tilt', `${(spread(i) * 7).toFixed(1)}deg`); return el; })));
}

// ---- variant 2: a deck, and a "pick..." menu ----------------------------------------------------------------------------
function deck(spec: DrawPickerSpec): HTMLElement {
  const picked = spec.options.find(o => o.id === spec.value);
  const menu = h('select', { className: 'draw-menu', aria: { label: `${spec.title}: pick a card` }, onchange: () => spec.onChange(menu.value) } as Partial<HTMLSelectElement>,
    new Option('Random (drawn at commit)', ''), ...spec.options.map(o => new Option(`${o.label}${o.count && o.count > 1 ? ` ×${o.count}` : ''}`, o.id)));
  menu.value = spec.value;
  return h('div', { className: 'draw-deck' },
    h('div', { className: 'draw-stack', aria: { label: `${total(spec.options)} cards left` } },
      h('span', { className: 'draw-back b3' }), h('span', { className: 'draw-back b2' }),
      picked ? h('span', { className: 'draw-back top named' }, faceOf(picked)) : h('span', { className: 'draw-back top', textContent: '?' }),
      h('span', { className: 'draw-count', textContent: String(total(spec.options)) })),
    h('div', { className: 'draw-side' }, h('label', {}, 'Pick…', menu), spec.value ? button('Back to random', () => spec.onChange(''), { className: 'mini' }) : null));
}

// ---- variant 3: a staged ghost card that can be rolled, rerolled or swapped --------------------------------------------
function ghost(spec: DrawPickerSpec, repaint: () => void): HTMLElement {
  const picked = spec.options.find(o => o.id === spec.value);
  // A roll names a card at random from what is left, weighted by how many of each remain.
  const roll = () => {
    const pool = spec.options.flatMap(o => Array.from({ length: o.count ?? 1 }, () => o.id));
    if (!pool.length) return;
    let id = pool[Math.floor(Math.random() * pool.length)];
    // A reroll lands on another card when there is another to land on.
    if (id === spec.value && new Set(pool).size > 1) id = pool.filter(x => x !== spec.value)[Math.floor(Math.random() * (pool.length - pool.filter(x => x === spec.value).length))];
    spec.onChange(id);
  };
  const swap = h('select', { className: 'draw-menu', aria: { label: `${spec.title}: swap for another card` }, onchange: () => { if (swap.value) spec.onChange(swap.value); } } as Partial<HTMLSelectElement>,
    new Option('Swap…', ''), ...spec.options.map(o => new Option(o.label, o.id)));
  void repaint;
  return h('div', { className: 'draw-ghost' },
    h('button', { type: 'button', className: `draw-ghost-card${picked ? ' named' : ''}`, aria: { label: picked ? `${spec.title}: ${picked.label}. Click to reroll.` : `${spec.title}: random. Click to roll it now.` },
      title: picked ? 'Click to reroll' : 'Click to roll it now', onclick: roll }, picked ? faceOf(picked) : h('span', { className: 'draw-q', textContent: '?' })),
    h('div', { className: 'draw-side' },
      h('span', { className: 'draw-caption', textContent: picked ? `${picked.label} · named` : 'Random · drawn at commit' }),
      h('div', { className: 'row' }, button(picked ? 'Reroll' : 'Roll now', roll, { className: 'mini' }), swap, picked ? button('Random', () => spec.onChange(''), { className: 'mini' }) : null)));
}

/** One picker for a draw, in the variant in use. `repaint` redraws it in place when the variant switch is pressed. */
export function drawPicker(spec: DrawPickerSpec, repaint: () => void = () => {}): HTMLElement {
  const variant = drawVariant();
  const body = variant === 'deck' ? deck(spec) : variant === 'ghost' ? ghost(spec, repaint) : fan(spec);
  return h('div', { className: `draw-picker ${variant}`, data: { draw: spec.key, variant }, role: 'group', aria: { label: `${spec.title}: ${nameOf(spec) || 'random, drawn at commit'}` } },
    h('div', { className: 'draw-head' }, h('span', { className: 'section-micro-label', textContent: spec.title }),
      h('span', { className: 'draw-state', textContent: spec.value ? 'named' : 'random' })),
    inFlight() ? switcher(spec, repaint) : null,
    body,
    !spec.value && spec.randomNote ? h('p', { className: 'help draw-note', textContent: spec.randomNote }) : null);
}
