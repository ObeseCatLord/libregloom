// A camp that needs no private import: invented classes, cards, perks and items, a small party (with a bench and a
// retired veteran), and the bundled encounters as scenarios. The bench, the tests and `camp.html?bundled` use it, and
// it is safe to ship. A bundled encounter brings its own heroes (src/camp/table.ts), so the camp's characters play
// them in order. Nothing here comes from any game's data.
import type { ImportedCard, ImportedClass, ImportedItem, ImportedPerk } from '../import/digital';
import { buildRules, type CampaignRules } from '../campaign/data';
import { STATE_FORMAT, STATE_VERSION, type CampaignJournal, type CampaignState, type Member } from '../campaign/state';
import { bundledFixture, zooDeck } from '../content/zoo';
import { fixtureTable } from '../engine/table';
import { MAX_SEATS } from '../play/rules';
import { fixtureBundle, type StartPlan } from './table';
import type { Table } from './host';

const CLASSES = [
  { id: 'lantern', name: 'Lanternbearer', hp: 8, cards: ['Hold the Light', 'Lantern Sweep', 'Steady Glow', 'Flare Warning', 'Kindle the Wick', 'Shuttered Beam', 'Dawn Vigil', 'Burning Oil', 'Beacon Fall'] },
  { id: 'tide', name: 'Tidecaller', hp: 7, cards: ['Rising Swell', 'Ebb and Flow', 'Salt Lash', 'Undertow', 'Brine Veil', 'Drowned Bell', 'Spring Tide', 'Foam Step', 'Maelstrom'] },
  { id: 'grave', name: 'Gravewright', hp: 10, cards: ['Spade Strike', 'Bone Ledger', 'Cold Earth', 'Mourning Bell', 'Unquiet Rest', 'Lich Lantern', 'Last Rites', 'Hollow Step', 'Barrow Gate'] },
  { id: 'rope', name: 'Ropewright', hp: 9, cards: ['Hitch and Haul', 'Running Bowline', 'Snare Line', 'Slack Tide', 'Cinch Down', 'Grapple Arc', 'Splice', 'Hangman Drop', 'Tall Ship'] },
  { id: 'ember', name: 'Emberscribe', hp: 6, cards: ['Charred Margin', 'Ink of Ash', 'Scorch Letter', 'Smoulder', 'Footnote', 'Illuminate', 'Burnt Offering', 'Pyre Verse', 'Final Folio'] },
];
const levelOf = (i: number): number | string => (i < 6 ? 1 : i < 8 ? 2 : 3);
const half = (rows: string[], lost = false) => ({ rows, abilities: null, xp: 0, lost });

const cards: ImportedCard[] = CLASSES.flatMap((c, ci) => c.cards.map((name, i): ImportedCard => ({
  id: 100 * (ci + 1) + i, key: `${c.id}-${i}`, name, classId: c.id, level: levelOf(i), initiative: 12 + ((i * 7 + ci * 5) % 70),
  top: half([`Attack ${1 + (i % 3)}`, i % 2 ? 'Range 3' : 'Target 2 enemies']),
  bottom: half([`Move ${2 + (i % 3)}`, i % 4 === 0 ? 'Heal 2, self' : 'Shield 1']),
})));
const classes: ImportedClass[] = CLASSES.map((c, ci) => ({
  id: c.id, name: c.name, health: Array.from({ length: 9 }, (_, l) => c.hp + l), handSize: 5,
  cardIds: cards.filter(x => x.classId === c.id).map(x => x.id), ...(ci === 4 ? {} : {}),
}));
const perks: ImportedPerk[] = CLASSES.flatMap(c => [
  { id: `${c.id}-p1`, classId: c.id, name: 'Lean deck', text: 'Remove two -1 cards', available: 1, add: [], remove: ['AMC_Basic_M1', 'AMC_Basic_M1'] },
  { id: `${c.id}-p2`, classId: c.id, name: 'Trade a miss', text: 'Replace one -1 card with one +1 card', available: 2, add: ['AMC_Basic_P1'], remove: ['AMC_Basic_M1'] },
  { id: `${c.id}-p3`, classId: c.id, name: 'Heavy hand', text: 'Add two +1 cards', available: 1, add: ['AMC_Basic_P1', 'AMC_Basic_P1'], remove: [] },
  { id: `${c.id}-p4`, classId: c.id, name: 'Kindled', text: 'Add one +0 fire card', available: 2, add: ['AMC_Fire'], remove: [] },
].map(p => ({ ...p, ignoreScenarioEffects: false, ignoreItemEffects: false })));
const item = (id: string, name: string, slot: string, cost: number, rows: string[]): ImportedItem =>
  ({ id, key: id, name, slot, cost, count: 1, usage: 'Unrestricted', rarity: 'Common', prosperity: 1, rows });
const items: ImportedItem[] = [
  item('it-cap', 'Tinner’s Cap', 'Head', 20, ['Reduce damage from one attack by 1']),
  item('it-helm', 'Watchman’s Helm', 'Head', 30, ['Ignore one condition']),
  item('it-coat', 'Oilcloth Coat', 'Body', 20, ['Shield 1 when you rest']),
  item('it-mail', 'Salt-hardened Mail', 'Body', 40, ['Shield 1 on your turn']),
  item('it-boots', 'Quiet Boots', 'Legs', 20, ['+1 to a move']),
  item('it-axe', 'Hatchet', 'OneHand', 20, ['+1 to an attack']),
  item('it-hook', 'Boathook', 'OneHand', 25, ['Pull 1 on an attack']),
  item('it-maul', 'Cooper’s Maul', 'TwoHand', 35, ['+2 to an attack']),
  item('it-salve', 'Healing Salve', 'SmallItem', 15, ['Heal 3, self; spent']),
  item('it-flint', 'Flint and Steel', 'SmallItem', 10, ['Infuse fire; spent']),
  item('it-whistle', 'Bone Whistle', 'SmallItem', 10, ['Move 2; spent']),
];
const modifiers = {
  cards: [['AMC_Basic_P0', '+0'], ['AMC_Basic_P1', '+1'], ['AMC_Basic_P2', '+2'], ['AMC_Basic_M1', '-1'], ['AMC_Basic_M2', '-2'], ['AMC_Basic_T0', 'null'], ['AMC_Basic_T2', 'x2'], ['AMC_Fire', '+0 Fire']]
    .map(([id, label]) => ({ id, value: label, label, rolling: false, shuffle: false })),
  decks: [{ id: 'Standard', monster: false, reducedRandomness: false, cards: [
    ...Array(6).fill('AMC_Basic_P0'), ...Array(5).fill('AMC_Basic_P1'), 'AMC_Basic_P2', ...Array(5).fill('AMC_Basic_M1'), 'AMC_Basic_M2', 'AMC_Basic_T0', 'AMC_Basic_T2'] }],
};

/** Scenarios by id: the Salt Vault and a few zoo encounters, which the table runs on their own boards. */
export const BUNDLED_SCENARIOS = ['salt-vault', 'zoo/monster-tie', 'zoo/push-into-trap', 'zoo/door-and-reveal', 'zoo/long-rest'];
const scenarios = BUNDLED_SCENARIOS.map(id => ({ id, title: bundledFixture(id)?.title ?? id }));

export function bundledRules(): CampaignRules {
  return buildRules({ classes, cards, items, perks, modifiers, scenarios });
}

const perkIds = (classId: string, ticks: Record<string, number>) => Object.fromEntries(Object.entries(ticks).map(([k, v]) => [`${classId}-${k}`, v]));
function member(name: string, classId: string, level: number, o: Partial<Member> & { equipped?: string[] } = {}): Member {
  const own = cards.filter(c => c.classId === classId && (typeof c.level === 'number' ? c.level : 1) <= level);
  return {
    id: `${classId}-${name.toLowerCase().replace(/\W+/g, '-')}`, name, classId, level, xp: [0, 0, 45, 95, 150, 210, 275, 345, 420, 500][level] + 7, gold: 20 + level * 11,
    checks: 0, perkPoints: 0, perks: {}, ownedCards: own.map(c => c.id), hand: own.slice(0, 5).map(c => c.id), items: o.items ?? [], equipped: o.equipped ?? o.items ?? [],
    active: true, retired: false, notes: '', ...o,
  };
}

/** The bundled party: three on the road, two on the bench, one retired. */
export function bundledState(): CampaignState {
  const vessa = member('Vessa Thornwick', 'lantern', 3, { perks: perkIds('lantern', { p1: 1, p2: 1 }), perkPoints: 1,
    items: ['it-cap', 'it-coat', 'it-axe', 'it-salve', 'it-boots', 'it-flint'], equipped: ['it-cap', 'it-axe', 'it-salve'] });
  const orrin = member('Orrin Ashgrove', 'grave', 2, { perks: perkIds('grave', { p1: 1 }), items: ['it-mail', 'it-maul', 'it-flint'] });
  const mirelle = member('Mirelle Dunmore', 'tide', 4, { perks: perkIds('tide', { p3: 1, p4: 1, p2: 1 }), checks: 2, items: ['it-helm', 'it-boots', 'it-hook', 'it-salve', 'it-whistle'], equipped: ['it-helm', 'it-boots', 'it-hook'] });
  const tallow = member('Tallow', 'ember', 1, { active: false });
  const brannoch = member('Brannoch Vale', 'rope', 5, { active: false, perks: perkIds('rope', { p1: 1, p2: 2, p4: 1 }), items: ['it-mail', 'it-axe'], perkPoints: 0 });
  const hob = member('Old Hob', 'grave', 9, { active: false, retired: true, perks: perkIds('grave', { p1: 1, p2: 2, p3: 1, p4: 2 }), items: [] });
  return {
    format: STATE_FORMAT, version: STATE_VERSION, name: 'The Salt Road', prosperityXp: 4, reputation: 1, donations: 0, partyGold: 0,
    scenarios: Object.fromEntries(BUNDLED_SCENARIOS.map((id, i) => [id, i < 4 ? 'available' : 'locked'])),
    achievements: [], members: [vessa, orrin, mirelle, tallow, brannoch, hob],
    source: { kind: 'empty', campaign: 'The Salt Road' }, notes: '',
  };
}
export const bundledJournal = (): CampaignJournal => ({ base: bundledState(), commands: [] });

/** Opens a bundled encounter for a camp plan: the fixture's own board and heroes, seated by the plan. */
export function bundledTable(plan: StartPlan, seed: number): { table: Table; members: string[] } {
  const fixture = bundledFixture(plan.scenario);
  if (!fixture) throw Error(`No bundled encounter named ${plan.scenario}.`);
  const { journal, members } = fixtureBundle(plan, fixture, seed);
  const { rules, content } = fixtureTable(fixture, zooDeck);
  const history = rules.replay(journal);
  return { table: { game: { seats: MAX_SEATS, apply: rules.apply, view: rules.view }, history, journal, content, rules }, members };
}
export function bundledReopen(journal: import('../play/rules').Journal): Table {
  const fixture = journal.setup.fixture;
  if (!fixture) throw Error('This table is not a bundled encounter.');
  const { rules, content } = fixtureTable(fixture, zooDeck);
  return { game: { seats: MAX_SEATS, apply: rules.apply, view: rules.view }, history: rules.replay(journal), journal, content, rules };
}
