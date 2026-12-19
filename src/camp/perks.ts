// Perks as a shelf of tiles: one tile per checkmark box. Dragging a tile onto the shelf ticks it, dragging it out takes
// the tick back. A pure model of what may move and why not. No DOM.
export interface PerkBox { id: string; text: string; available: number; ticked: number; add: string[]; remove: string[] }
export interface Tile { perk: string; box: number; applied: boolean; text: string; add: string[]; remove: string[] }

/** Every perk's boxes, in perk order: the first `ticked` of each are applied. */
export function tiles(perks: PerkBox[]): Tile[] {
  return perks.flatMap(p => Array.from({ length: p.available }, (_, box) => ({ perk: p.id, box, applied: box < p.ticked, text: p.text, add: p.add, remove: p.remove })));
}
export type Verdict = { ok: true } | { ok: false; reason: string };
/** A tile onto the shelf. */
export function canApply(perk: Pick<PerkBox, 'text' | 'available' | 'ticked'>, perkPoints: number, mayEdit: boolean): Verdict {
  if (!mayEdit) return { ok: false, reason: 'Perks can only be changed in camp by the character’s player or the host.' };
  if (perk.ticked >= perk.available) return { ok: false, reason: `Every box of “${perk.text}” is already ticked.` };
  if (perkPoints < 1) return { ok: false, reason: 'No perk to spend. Three battle-goal checkmarks, or a level, earn one.' };
  return { ok: true };
}
/** A tile out of the shelf. */
export function canRemove(perk: Pick<PerkBox, 'text' | 'ticked'>, mayEdit: boolean): Verdict {
  if (!mayEdit) return { ok: false, reason: 'Perks can only be changed in camp by the character’s player or the host.' };
  return perk.ticked > 0 ? { ok: true } : { ok: false, reason: `“${perk.text}” is not on the shelf.` };
}
