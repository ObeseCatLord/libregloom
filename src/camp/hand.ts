// The hand as an ordered strip: cards come in from the pool, go back, and are rearranged. A pure model of the drags. No DOM.
export interface HandMove { hand: number[]; error?: string }

/**
 * Moves `card` to position `at` of the hand (null: out of it). A card from the pool needs room; a card already in the
 * hand only changes place. `at` counts positions in the hand before the move.
 */
export function moveCard(hand: number[], card: number, at: number | null, size: number): HandMove {
  const from = hand.indexOf(card);
  if (at === null) return { hand: from < 0 ? hand : hand.filter(c => c !== card) };
  if (from < 0 && hand.length >= size) return { hand, error: `The hand is full (${hand.length} of ${size}). Drag a card out first.` };
  const rest = hand.filter(c => c !== card);
  const index = Math.max(0, Math.min(rest.length, from >= 0 && at > from ? at - 1 : at));
  return { hand: [...rest.slice(0, index), card, ...rest.slice(index)] };
}
