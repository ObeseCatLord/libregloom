// The card choice of card selection as plain data (no DOM): which card is in the primary (lead) zone, which in the secondary,
// and the order the player keeps the hand and the piles in. `picked` is [lead, second]; a lone card is always the lead.
export interface Pick { picked: number[]; lead: number | null }
export type Slot = 'primary' | 'secondary';

export const secondOf = (p: Pick): number | null => p.picked.find(id => id !== p.lead) ?? null;
const make = (lead: number | null, second: number | null): Pick => {
  const picked = [lead, second].filter((x): x is number => x !== null);
  return { picked, lead: picked[0] ?? null };
};

/** Puts a card (from the hand or the other zone) in a zone. A card dropped on an occupied zone sends the occupant back to the hand, unless it came from the other zone, in which case they swap. */
export function toSlot(p: Pick, card: number, slot: Slot): Pick {
  const lead = p.lead, second = secondOf(p);
  if (slot === 'primary') {
    if (card === lead) return p;
    if (card === second) return make(card, lead);
    return make(card, second);
  }
  if (card === second) return p;
  if (card === lead) return second === null ? p : make(second, card);
  // Nothing in the primary yet: the first card goes there, whichever zone it was dropped on.
  return lead === null ? make(card, null) : make(lead, card);
}

/** Takes a card out of both zones (back to the hand). */
export function fromSlots(p: Pick, card: number): Pick {
  if (!p.picked.includes(card)) return p;
  return card === p.lead ? make(secondOf(p), null) : make(p.lead, null);
}

/** The keyboard and click fallback: a card in the hand goes to the first empty zone (the secondary one is replaced when both are full); a card in a zone goes back. */
export function clickCard(p: Pick, card: number): Pick {
  if (p.picked.includes(card)) return fromSlots(p, card);
  if (p.lead === null) return make(card, null);
  return make(p.lead, card);
}

/** The other card leads. */
export const swapSlots = (p: Pick): Pick => (secondOf(p) === null ? p : make(secondOf(p), p.lead));

/** `ids` with `card` moved next to `over` (before it, or after it); `over` null moves it to the end. Ids not in the list are ignored. */
export function reorder(ids: number[], card: number, over: number | null, after: boolean): number[] {
  if (!ids.includes(card)) return ids;
  const rest = ids.filter(id => id !== card);
  if (over === null || over === card || !rest.includes(over)) return [...rest, card];
  const at = rest.indexOf(over) + (after ? 1 : 0);
  return [...rest.slice(0, at), card, ...rest.slice(at)];
}

/** `ids` in the player's saved order; cards the order has not seen yet keep their own order, after the known ones. */
export function inOrder(ids: number[], saved: number[] | undefined): number[] {
  if (!saved?.length) return ids;
  const known = saved.filter(id => ids.includes(id));
  return [...known, ...ids.filter(id => !known.includes(id))];
}
