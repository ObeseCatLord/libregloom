// The camp's shop: what is in the supply at each prosperity, who may buy what, what a sale pays and where it goes. The
// public tests use invented items; the last test reads the private GH2E import and skips without it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRules, type CampaignRules } from '../../src/campaign/data';
import { sellPrice } from '../../src/campaign/rules';
import { step, type CampaignAction, type CampaignState, type Member, type Revision } from '../../src/campaign/state';
import { canBuy, copiesHeld, FILTERS, hasShop, itemNo, matches, shopView } from '../../src/camp/shop';
import { memberView } from '../../src/camp/view';
import { gh2eRules, hasGh2e } from './gh2e-helpers';
import type { ImportedItem } from '../../src/import/digital';

const item = (n: number, o: Partial<ImportedItem> = {}): ImportedItem => ({ id: `gh2e-${n}`, key: `gh2e-${n}`, name: `Thing ${n}`, slot: 'small', cost: 10, count: 2, usage: 'Spent', rarity: '', prosperity: 1, rows: [`Do ${n}.`], ...o });
const rulesOf = (items: ImportedItem[], ruleset = 'gh2e'): CampaignRules => buildRules({
  classes: [], cards: [], items, perks: [], scenarios: [], ruleset,
  modifiers: { cards: [], decks: [{ id: 'Standard', monster: false, reducedRandomness: false, cards: ['+0'] }] },
});
const member = (id: string, gold: number, items: string[] = []): Member => ({
  id, name: id.toUpperCase(), classId: 'c', level: 1, xp: 0, gold, checks: 0, perkPoints: 0, perks: {}, ownedCards: [], hand: [], items, equipped: [],
  active: true, retired: false, notes: '',
});
const campaign = (members: Member[], extra: Partial<CampaignState> = {}): CampaignState => ({
  format: 'libregloom-campaign', version: 1, name: 't', prosperityXp: 0, reputation: 0, donations: 0, partyGold: 0, scenarios: {}, achievements: [],
  members, source: { kind: 'empty', campaign: 't' }, notes: '', ...extra,
});
const run = (state: CampaignState, rules: CampaignRules, action: CampaignAction): CampaignState => {
  const history: Revision[] = [{ state, event: '', parent: null }];
  return step(history, { id: 'x', seat: 0, revision: 0, action }, rules).state;
};

const items = [item(1), item(2, { cost: 25, count: 1 }), item(17, { prosperity: 2 }), item(40, { prosperity: 0, cost: 0, rarity: 'Random' }), item(41, { prosperity: 0, cost: 35 })];

test('the supply is the items of the prosperity level and below, in number order, minus the copies held', () => {
  const rules = rulesOf(items);
  const s = campaign([member('a', 50, ['gh2e-1']), member('b', 50, ['gh2e-1'])]);
  const shop = shopView(s, rules)!;
  assert.equal(shop.prosperity, 1);
  assert.deepEqual(shop.items.map(i => i.no), ['002'], 'two copies of 001 are held; 017 waits for prosperity 2; 040 and 041 are not in the supply');
  assert.equal(shop.items[0].left, 1);
  const p2 = shopView(campaign([member('a', 50, ['gh2e-1'])], { prosperityXp: 5 }), rules)!;
  assert.equal(p2.prosperity, 2);
  assert.deepEqual(p2.items.map(i => [i.no, i.left]), [['001', 1], ['002', 1], ['017', 2]]);
  assert.equal(copiesHeld(s, 'gh2e-1'), 2);
  assert.equal(itemNo('gh2e-5'), '005');
});

test('only the GH2E box has a shop', () => {
  assert.equal(hasShop(rulesOf(items)), true);
  assert.equal(hasShop(rulesOf(items, 'gh')), false);
  assert.equal(shopView(campaign([]), rulesOf(items, 'jotl')), null);
  assert.equal(hasShop(rulesOf([])), false);
});

test('buying costs the printed price, one copy each, and only while the box has copies', () => {
  const rules = rulesOf(items);
  const s = campaign([member('a', 30), member('b', 30), member('c', 5)]);
  const a = run(s, rules, { type: 'buy', member: 'a', item: 'gh2e-2' });
  assert.equal(a.members[0].gold, 5); assert.deepEqual(a.members[0].items, ['gh2e-2']);
  assert.throws(() => run(a, rules, { type: 'buy', member: 'b', item: 'gh2e-2' }), /No copy of Thing 2 is left/, 'the box had one copy of 002');
  assert.throws(() => run(a, rules, { type: 'buy', member: 'a', item: 'gh2e-2' }), /already owns/);
  assert.throws(() => run(s, rules, { type: 'buy', member: 'c', item: 'gh2e-1' }), /costs 10 gold; C has 5/);
  assert.throws(() => run(s, rules, { type: 'buy', member: 'a', item: 'gh2e-17' }), /not in the shop yet/, 'prosperity 2 items are not open at prosperity 1');
  // The same checks, as the shop's buttons say them.
  const shop = shopView(s, rules)!;
  const two = shop.items.find(i => i.id === 'gh2e-2')!;
  assert.deepEqual(canBuy(two, { name: 'A', gold: 30, items: [] }, two.id), { ok: true });
  assert.match((canBuy(two, { name: 'C', gold: 5, items: [] }, two.id) as { reason: string }).reason, /costs 25 gold; C has 5/);
  assert.match((canBuy(two, { name: 'A', gold: 30, items: [{ id: two.id }] }, two.id) as { reason: string }).reason, /already owns/);
  assert.match((canBuy({ ...two, left: 0 }, { name: 'A', gold: 30, items: [] }, two.id) as { reason: string }).reason, /No copy/);
});

test('a sale pays half the cost rounded down, unequips the item and returns it to the supply', () => {
  const rules = rulesOf(items);
  assert.equal(sellPrice({ cost: 15 }), 7); assert.equal(sellPrice({ cost: 35 }), 17); assert.equal(sellPrice({ cost: 0 }), 0);
  const s = campaign([member('a', 0, ['gh2e-41', 'gh2e-1']), member('b', 40)]);
  s.members[0].equipped = ['gh2e-41'];
  assert.equal(shopView(s, rules)!.items.some(i => i.id === 'gh2e-41'), false, 'a treasure item is not in the supply while it is held');
  const sold = run(s, rules, { type: 'sell', member: 'a', item: 'gh2e-41' });
  assert.equal(sold.members[0].gold, 17); assert.deepEqual(sold.members[0].equipped, []); assert.deepEqual(sold.members[0].items, ['gh2e-1']);
  const back = shopView(sold, rules)!.items.find(i => i.id === 'gh2e-41');
  assert.ok(back, 'the sold item is in the available supply, whatever its prosperity');
  assert.equal(back!.left, 2);
  const again = run(sold, rules, { type: 'buy', member: 'b', item: 'gh2e-41' });
  assert.equal(again.members[1].items[0], 'gh2e-41');
  // A price the seat names is not used: the host strips it before it reaches the rules (src/camp/host.ts).
  const view = memberView(sold.members[0], rules);
  assert.deepEqual(view.items.map(i => [i.id, i.cost, i.sell]), [['gh2e-1', 10, 5]]);
});

test('the kind filters pick items by their slot, in either spelling', () => {
  const kinds = (slot: string) => FILTERS.filter(f => f.id !== 'all' && matches({ slot }, f.id)).map(f => f.id);
  assert.deepEqual(kinds('onehand'), ['hand']); assert.deepEqual(kinds('twohand'), ['two']); assert.deepEqual(kinds('small'), ['small']); assert.deepEqual(kinds('Head'), ['head']);
  assert.equal(matches({ slot: 'legs' }, 'all'), true);
});

const skip = hasGh2e() ? false : 'no private GH2E import';
test('the GH2E import: prosperity 1 opens items 001 to 016, and every print can be sold for half', { skip }, async () => {
  const rules = await gh2eRules();
  assert.equal(hasShop(rules), true);
  const shop = shopView(campaign([]), rules)!;
  assert.deepEqual(shop.items.map(i => i.no).filter((n, i, all) => all.indexOf(n) === i).slice(0, 3), ['001', '002', '003']);
  assert.equal(shop.items.length, 16, 'the starting supply has 16 items');
  assert.ok(Math.max(...shop.items.map(i => Number(i.no))) <= 16);
  const p9 = shopView(campaign([], { prosperityXp: 99 }), rules)!;
  assert.equal(p9.prosperity, 9);
  assert.deepEqual(p9.items.map(i => i.no), Array.from({ length: 68 }, (_, i) => String(i + 1).padStart(3, '0')), 'prosperity 9 opens items 001 to 068');
  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => shopView(campaign([], { prosperityXp: [0, 5, 12, 22, 33, 45, 59, 74, 89][n - 1] }), rules)!.items.length);
  assert.deepEqual(sizes, [16, 24, 32, 40, 48, 53, 58, 63, 68], 'the rulebook’s supply table: 16, then 8 a level to level 5, then 5 a level');
  for (const i of rules.items.values()) assert.equal(sellPrice(i), Math.floor(i.cost / 2));
});
