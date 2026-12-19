// The card choice of card selection as plain data (no DOM): the card in each of the two slots (either may be empty while the
// player sorts through their hand; Ready needs both), and the order the player keeps the hand and the piles in. The primary
// slot is the lead: its card sets the initiative.
export interface Pick { primary: number | null; secondary: number | null }
export type Slot = 'primary' | 'secondary';

export const emptyPick = (): Pick => ({ primary: null, secondary: null });
/** The cards in the slots, primary first (whichever are filled). */
export const pickedIds = (p: Pick): number[] => [p.primary, p.secondary].filter((x): x is number => x !== null);
export const isPicked = (p: Pick, card: number) => p.primary === card || p.secondary === card;
export const isComplete = (p: Pick) => p.primary !== null && p.secondary !== null;
/** The first empty slot, primary first (where a card goes when the keyboard just says "choose it"). */
export const firstEmpty = (p: Pick): Slot | null => (p.primary === null ? 'primary' : p.secondary === null ? 'secondary' : null);
/** The choice without cards the hand no longer holds. */
export const within = (p: Pick, hand: number[]): Pick => ({ primary: p.primary !== null && hand.includes(p.primary) ? p.primary : null, secondary: p.secondary !== null && hand.includes(p.secondary) ? p.secondary : null });

/** Puts a card (from the hand or the other slot) in a slot. A card dropped on an occupied slot sends the occupant back to the hand, unless it came from the other slot, in which case they swap. A slot can be filled while the other is empty. */
export function toSlot(p: Pick, card: number, slot: Slot): Pick {
  if (p[slot] === card) return p;
  const next = { ...p };
  const from: Slot | null = p.primary === card ? 'primary' : p.secondary === card ? 'secondary' : null;
  const occupant = p[slot];
  if (from) next[from] = occupant;
  next[slot] = card;
  return next;
}

/** Takes a card out of both slots (back to the hand). */
export function fromSlots(p: Pick, card: number): Pick {
  return { primary: p.primary === card ? null : p.primary, secondary: p.secondary === card ? null : p.secondary };
}

/** The other card leads. */
export const swapSlots = (p: Pick): Pick => ({ primary: p.secondary, secondary: p.primary });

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
