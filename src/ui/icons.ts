// The table's icon set for card faces and the decision bar. The artwork is the Gloomhaven creator icon pack
// (src/ui/icons/gloomhaven/, CC BY-NC-SA 4.0, see its LICENSE.md), registered by ./icons/pack.ts. The simple shapes below
// are the fallback for anything the pack lacks (lost, discard, a few conditions) and also give the full list of names, so
// pure code (card text parsing) can ask "is there an icon" without the SVG files. An icon neither has falls back to text.

const svg = (body: string, extra = '') => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra}>${body}</svg>`;

/** Action icons: what a card line does. */
const ACTIONS = {
  // A boot print: heel and sole, with a step arrow.
  move: svg('<path d="M5 17c3 0 4-2 5-5s2-5 5-5c2 0 3 1 3 3 0 3-3 4-3 7v1H7a2 2 0 0 1-2-1z" fill="currentColor" fill-opacity=".18"/><path d="M7 21h9"/>'),
  // A sword, point up and to the right.
  attack: svg('<path d="M5 19 17 7"/><path d="M14 4h6v6" /><path d="M8 13l3 3"/><path d="M4 20l2-2"/>'),
  // An arrow flying to a ring.
  range: svg('<path d="M3 12h9"/><path d="M9 8l4 4-4 4"/><circle cx="18" cy="12" r="3.4"/>'),
  // A crosshair.
  target: svg('<circle cx="12" cy="12" r="6.2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  // A hop: an arc between two feet.
  jump: svg('<path d="M3 18c2-9 16-9 18 0"/><path d="M17 13l4 5-5 1"/>'),
  // A pair of wings.
  fly: svg('<path d="M12 18V8"/><path d="M12 9C9 4 5 4 3 6c0 5 4 7 9 7"/><path d="M12 9c3-5 7-5 9-3 0 5-4 7-9 7"/>'),
  teleport: svg('<path d="M4 12h3m3 0h4m3 0h3"/><circle cx="12" cy="12" r="8" stroke-dasharray="2.5 3"/>'),
  // Push: a block, an arrow leaving it. Pull: an arrow into the block.
  push: svg('<rect x="3" y="8" width="5" height="8" rx="1" fill="currentColor" fill-opacity=".2"/><path d="M11 12h10"/><path d="M17 8l4 4-4 4"/>'),
  pull: svg('<rect x="16" y="8" width="5" height="8" rx="1" fill="currentColor" fill-opacity=".2"/><path d="M13 12H3"/><path d="M7 8l-4 4 4 4"/>'),
  // A cross, soft at the corners.
  heal: svg('<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" fill="currentColor" fill-opacity=".2"/>'),
  // A heater shield.
  shield: svg('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z" fill="currentColor" fill-opacity=".2"/>'),
  // A strike that comes back: a turn-around arrow with a spike.
  retaliate: svg('<path d="M5 8h10a4 4 0 0 1 0 8H8"/><path d="M8 5 5 8l3 3"/><path d="M17 16l3 4"/>'),
  // A coin.
  loot: svg('<circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity=".18"/><circle cx="12" cy="12" r="4.6"/><path d="M12 9.5v5"/>'),
  // An arrow through a bar.
  pierce: svg('<path d="M3 12h18"/><path d="M17 8l4 4-4 4"/><path d="M10 6v12"/>'),
  xp: svg('<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.3 6L12 16.4 6.6 19.4l1.3-6L3.4 9.3l6-.7z" fill="currentColor" fill-opacity=".25"/>'),
  area: svg('<path d="M12 3l7 4v8l-7 4-7-4V7z" stroke-dasharray="3 2.5"/><circle cx="12" cy="11" r="1.4" fill="currentColor"/>'),
} as const;

/** Conditions and boons. */
const CONDITIONS = {
  poison: svg('<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="currentColor" fill-opacity=".22"/><path d="M9.5 15h5"/>'),
  wound: svg('<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 12l6 4M15 12l-6 4"/>'),
  stun: svg('<path d="M12 3l1.8 4.2L18 8l-3.2 3 1 4.5L12 13l-3.8 2.5 1-4.5L6 8l4.2-.8z"/><path d="M5 19h14"/>'),
  muddle: svg('<path d="M4 9c2-3 4-3 6 0s4 3 6 0 3-2 4 0"/><path d="M4 15c2-3 4-3 6 0s4 3 6 0 3-2 4 0"/>'),
  immobilize: svg('<circle cx="9" cy="12" r="4"/><circle cx="15" cy="12" r="4"/>'),
  disarm: svg('<path d="M5 19 17 7"/><path d="M14 4h6v6"/><path d="M3 3l18 18"/>'),
  strengthen: svg('<path d="M12 20V6"/><path d="M6 12l6-6 6 6"/><path d="M6 20h12"/>'),
  invisible: svg('<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/><path d="M4 4l16 16"/>'),
  curse: svg('<path d="M15 4a8 8 0 1 0 5 12A7 7 0 0 1 15 4z" fill="currentColor" fill-opacity=".22"/><path d="M17 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>'),
  bless: svg('<circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity=".25"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
  ward: svg('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="M12 8v7M9 11.5h6"/>'),
  brittle: svg('<path d="M12 3l2 6 5 1-4 4 1 6-4-3-4 3 1-6-4-4 5-1z"/><path d="M12 9l-1 4 2 2"/>'),
  bane: svg('<circle cx="12" cy="12" r="8"/><path d="M12 7v6l3 2"/>'),
  regenerate: svg('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v4h-4"/><path d="M12 9v6M9 12h6"/>'),
  impair: svg('<path d="M5 19 12 5l7 14z"/><path d="M12 10v4"/>'),
  infect: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.5 5.500l2 2M16.5 16.500l2 2M18.5 5.500l-2 2M7.5 16.500l-2 2"/>'),
} as const;

/** The six elements, each its own shape (colours come from `.el-<name>`). */
const ELEMENTS = {
  fire: svg('<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-7 1-10z" fill="currentColor" fill-opacity=".3"/>'),
  ice: svg('<path d="M12 2v20M3.3 7 20.7 17M3.3 17 20.7 7"/><path d="M9.5 4 12 6.5 14.5 4M9.5 20 12 17.5 14.5 20"/>'),
  air: svg('<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/><path d="M3 19h6"/>'),
  earth: svg('<path d="M3 19 9 8l4 6 3-4 5 9z" fill="currentColor" fill-opacity=".3"/>'),
  light: svg('<circle cx="12" cy="12" r="4.5" fill="currentColor" fill-opacity=".3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
  dark: svg('<path d="M16 3a9 9 0 1 0 5 13A8 8 0 0 1 16 3z" fill="currentColor" fill-opacity=".3"/>'),
} as const;

/** Card-frame marks: burned when played (lost), kept in play (persistent), and where a spent card goes. */
const MARKS = {
  // A flame in a diamond: this half is burned when it is played.
  lost: svg('<path d="M12 2 22 12 12 22 2 12z" fill="currentColor" fill-opacity=".18"/><path d="M12 7c.7 2.5 3 3.5 3 6a3 3 0 0 1-6 0c0-1.5.6-2 1.2-2.6.2 1 .6 1.6 1.2 1.6 0-2.5-1-4 .6-5z" fill="currentColor"/>'),
  // Circling arrows: this half stays in play.
  persistent: svg('<path d="M4 12a8 8 0 0 1 14-5"/><path d="M19 3v4h-4"/><path d="M20 12a8 8 0 0 1-14 5"/><path d="M5 21v-4h4"/>'),
  discard: svg('<path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>'),
  cross: svg('<path d="M4 4l16 16M20 4 4 20" stroke-width="2.6"/>'),
} as const;

/** The official artwork by icon name, filled in by ./icons/pack.ts in the browser (inline SVG, so `currentColor` works). */
let PACK: Record<string, string> = {};
export const setIconPack = (pack: Record<string, string>) => { PACK = pack; };
export const hasOfficialIcon = (name: string) => name in PACK;

export type ActionIcon = keyof typeof ACTIONS;
export type ConditionIcon = keyof typeof CONDITIONS;
export type ElementIcon = keyof typeof ELEMENTS;
export type MarkIcon = keyof typeof MARKS;
export const ICONS: Record<string, string> = { ...ACTIONS, ...CONDITIONS, ...ELEMENTS, ...MARKS };

export const isAction = (name: string): name is ActionIcon => name in ACTIONS;
export const isCondition = (name: string): name is ConditionIcon => name in CONDITIONS;
export const isElement = (name: string): name is ElementIcon => name in ELEMENTS;
export const hasIcon = (name: string) => name in ICONS;

/** The markup of one icon, wrapped so CSS can colour it by family; undefined when the set has none (callers write the word). */
export function iconHtml(name: string): string | undefined {
  const body = PACK[name] ?? ICONS[name];
  if (!body) return undefined;
  const family = isAction(name) ? 'action' : isCondition(name) ? 'condition' : isElement(name) ? 'element' : 'mark';
  return `<span class="icon ${family} i-${name}${name in PACK ? ' official' : ''}" data-icon="${name}">${body}</span>`;
}

/** An element spent (consumed): its icon with a cross over it. */
export const consumeHtml = (element: string) => `<span class="icon element consume i-${element}" data-icon="consume-${element}" title="Consume ${element}">${PACK[element] ?? ELEMENTS[element as ElementIcon] ?? ''}${PACK.consume ?? MARKS.cross}</span>`;
