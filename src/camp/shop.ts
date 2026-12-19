// The camp's shop: what the party can buy and what each character can sell, by the Gloomhaven 2nd Edition rules.
// Items open by prosperity level (rulebook "Item Supplies", p. 52); a sold item returns to the available supply (p. 52,
// p. 57); a character may own one copy of an item, and the box holds `count` copies of each (p. 57, "Purchase Items").
// A sale pays half the printed cost, rounded down (p. 57). Pure: it reads the campaign and the host's import, and the
// item text it carries comes from that import at run time (nothing of it is in the repository).
import type { CampaignRules } from '../campaign/data';
import { inSupply, prosperityLevelOf } from '../campaign/progress';
import { sellPrice } from '../campaign/rules';
import type { CampaignState } from '../campaign/state';
import { slotKind, type SlotKind } from './slots';

export interface ShopItem {
  id: string; name: string; /** The printed number, "001". */ no: string; slot: string; cost: number; rows: string[];
  /** Copies of the item not yet in a character's pool, and the box's copies in all. */
  left: number; total: number;
}
export interface ShopView { prosperity: number; items: ShopItem[]; /** What the book says about reputation, which the import does not carry. */ note: string }

const plain = (row: string) => row.replace(/\s+/g, ' ').trim();
/** "gh2e-17" → "017". */
export const itemNo = (id: string) => { const n = /(\d+)$/.exec(id)?.[1]; return n ? n.padStart(3, '0') : id; };
const numeric = (id: string) => Number(/(\d+)$/.exec(id)?.[1] ?? 0);

/** How many copies of an item the party's characters hold. */
export function copiesHeld(state: Pick<CampaignState, 'members'>, id: string) {
  let n = 0;
  for (const m of state.members) for (const i of m.items) if (i === id) n++;
  return n;
}

/** Whether this campaign has a shop: only the GH2E box does so far. */
export const hasShop = (rules: CampaignRules) => rules.ruleset === 'gh2e' && rules.items.size > 0;

/** The shop's stock: the available supply at the campaign's prosperity, minus the copies the characters hold. */
export function shopView(state: CampaignState, rules: CampaignRules): ShopView | null {
  if (!hasShop(rules)) return null;
  const items = [...rules.items.values()].filter(i => inSupply(state, rules, i.id)).map((i): ShopItem => {
    const held = copiesHeld(state, i.id);
    return { id: i.id, name: i.name, no: itemNo(i.id), slot: i.slot, cost: i.cost, rows: i.rows.map(plain), left: Math.max(0, i.count - held), total: i.count };
  }).filter(i => i.left > 0).sort((a, b) => numeric(a.id) - numeric(b.id));
  return { prosperity: prosperityLevelOf(state, rules.ruleset), items, note: 'Some items need reputation with a faction; the requirement is printed on the item card and is not in the import, so check the card.' };
}

export type Verdict = { ok: true } | { ok: false; reason: string };
/** May the character buy the item now, and if not, why not. */
export function canBuy(item: Pick<ShopItem, 'name' | 'cost' | 'left'>, who: { name: string; gold: number; items: { id: string }[] }, id: string): Verdict {
  if (who.items.some(i => i.id === id)) return { ok: false, reason: `${who.name} already owns ${item.name}.` };
  if (item.left < 1) return { ok: false, reason: `No copy of ${item.name} is left in the supply.` };
  if (item.cost > who.gold) return { ok: false, reason: `${item.name} costs ${item.cost} gold; ${who.name} has ${who.gold}.` };
  return { ok: true };
}
export { sellPrice };

export type ShopFilter = 'all' | SlotKind;
export const FILTERS: { id: ShopFilter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'head', label: 'Head' }, { id: 'body', label: 'Body' }, { id: 'legs', label: 'Legs' },
  { id: 'hand', label: 'One hand' }, { id: 'two', label: 'Two hands' }, { id: 'small', label: 'Small' },
];
export const matches = (item: Pick<ShopItem, 'slot'>, filter: ShopFilter) => filter === 'all' || slotKind(item.slot) === filter;
