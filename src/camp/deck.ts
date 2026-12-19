// The attack modifier deck as a row of pips per value: null, -2, -1, +0, +1, +2, x2, then the specials (an element, a
// condition, a rolling card) so the shape of the distribution shows at a glance. No DOM.
export type DeckGroup = 'value' | 'element' | 'condition' | 'rolling' | 'other';
export interface DeckRow { label: string; count: number; group: DeckGroup; rank: number }

const ELEMENTS = /\b(fire|ice|frost|air|wind|earth|light|dark|any)\b/i;
const GROUP_ORDER: Record<DeckGroup, number> = { value: 0, element: 1, condition: 2, rolling: 3, other: 4 };

/** Where a label sits: plain values by size (null lowest, x2 highest), the specials after them. */
export function classify(label: string): { group: DeckGroup; rank: number } {
  const text = label.trim();
  const plain = text.match(/^(null|x2|[+-]\d+)$/i);
  if (plain) {
    const v = plain[1].toLowerCase();
    return { group: 'value', rank: v === 'null' ? -1000 : v === 'x2' ? 1000 : Number(v) };
  }
  if (/^rolling\b/i.test(text)) return { group: 'rolling', rank: 0 };
  if (/^[“"]|^(bless|curse)$/i.test(text) || /[“”"]/.test(text)) return { group: 'other', rank: 0 };
  // A value with an effect: "+0 Fire", "+1 Poison".
  if (/^(null|x2|[+-]\d+)\s+\S/i.test(text)) return { group: ELEMENTS.test(text) ? 'element' : 'condition', rank: Number(text.match(/^[+-]\d+/)?.[0] ?? 0) };
  return { group: ELEMENTS.test(text) ? 'element' : 'other', rank: 0 };
}

/** The deck's rows in display order. */
export function deckRows(deck: { label: string; count: number }[]): DeckRow[] {
  return deck.map(d => ({ ...d, ...classify(d.label) }))
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.rank - b.rank || a.label.localeCompare(b.label));
}

export interface DeckDelta { added: Record<string, number>; removed: Record<string, number> }
/** What changed between two decks, by label. */
export function deckDelta(before: { label: string; count: number }[], after: { label: string; count: number }[]): DeckDelta {
  const a = new Map(before.map(d => [d.label, d.count]));
  const b = new Map(after.map(d => [d.label, d.count]));
  const added: Record<string, number> = {}; const removed: Record<string, number> = {};
  for (const label of new Set([...a.keys(), ...b.keys()])) {
    const diff = (b.get(label) ?? 0) - (a.get(label) ?? 0);
    if (diff > 0) added[label] = diff; else if (diff < 0) removed[label] = -diff;
  }
  return { added, removed };
}
export const isEmptyDelta = (d: DeckDelta) => !Object.keys(d.added).length && !Object.keys(d.removed).length;
