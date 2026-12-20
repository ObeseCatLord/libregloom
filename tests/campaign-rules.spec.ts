// Pure tests for the campaign layer: decoding helpers, level-up and perk
// rules, the logged command history, and backup files. The last block reads
// the private Digital import and skips without it.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ImportedCard, ImportedCampaign, ImportedParty, ImportedPerk } from '../src/import/digital';
import { questStatus, readMember, readModifier, readPerk, Localizer } from '../src/import/digital';
import { buildRules, type ImportFiles } from '../src/campaign/data';
import {
  equipProblems, handProblems, levelForXp, levelUpChoices, maxHp, modifierDeck, prosperityLevel, sellPrice, smallItemSlots,
} from '../src/campaign/rules';
import {
  activeRevisions, applyCampaign, replayCampaign, seedFromImport, setPath, step, validateState,
  type CampaignAction, type CampaignJournal, type CampaignState,
} from '../src/campaign/state';
import { exportFile, importFile } from '../src/campaign/store';
import { partyLoadout } from '../src/campaign/api';
import { treasureText } from '../src/campaign/progress';

// ---- a small synthetic class -------------------------------------------------

const card = (id: number, level: number | string): ImportedCard => ({
  id, key: `c${id}`, name: `Card ${id}`, classId: 'TestID', level, initiative: id,
  top: { rows: [`Top ${id}`], abilities: {}, xp: 0, lost: false }, bottom: { rows: [`Bottom ${id}`], abilities: {}, xp: 0, lost: false },
});
const cards = [1, 2, 3, 4, 5, 6].map(i => card(i, 1)).concat([card(7, 'X'), card(8, 2), card(9, 2), card(10, 3), card(11, 4), card(12, 5)]);
const perk = (id: string, available: number, add: string[], remove: string[] = []): ImportedPerk => ({
  id, classId: 'TestID', name: id, text: `perk ${id}`, available, add, remove, ignoreScenarioEffects: false, ignoreItemEffects: false,
});
const files: ImportFiles = {
  classes: [{ id: 'TestID', name: 'Tester', health: [8, 9, 11, 12, 14, 15, 17, 18, 20], handSize: 4, cardIds: cards.map(c => c.id) }],
  cards,
  items: [
    { id: '1', key: 'Boots', name: 'Boots', slot: 'Legs', cost: 20, count: 2, usage: 'Spent', rarity: 'Rare', prosperity: 1, rows: ['Move +2'] },
    { id: '2', key: 'Potion', name: 'Potion', slot: 'SmallItem', cost: 15, count: 2, usage: 'Consumed', rarity: 'Rare', prosperity: 1, rows: [] },
    { id: '3', key: 'Potion2', name: 'Potion 2', slot: 'SmallItem', cost: 10, count: 2, usage: 'Consumed', rarity: 'Rare', prosperity: 1, rows: [] },
  ],
  perks: [perk('Test01', 2, [], ['M1', 'M1']), perk('Test02', 1, ['P0'], ['M2']), perk('Test03', 1, ['P1', 'P1'])],
  modifiers: {
    cards: ['P0', 'P1', 'P2', 'M1', 'M2', 'T0', 'T2'].map(id => ({ id, value: id, label: id, rolling: false, shuffle: false })),
    decks: [{ id: 'Standard', monster: false, reducedRandomness: false, cards: [
      ...Array(6).fill('P0'), ...Array(5).fill('P1'), 'P2', ...Array(5).fill('M1'), 'M2', 'T0', 'T2'] }],
  },
  scenarios: [{ id: 'S1', title: '1 First' }, { id: 'S2', title: '2 Second' }],
  party: null, campaign: null,
};
const rules = buildRules(files);
const progressRules = buildRules({
  ...files,
  ruleset: 'gh2e',
  progress: {
    personalQuests: [], battleGoals: [],
    treasures: Array.from({ length: 53 }, (_, i) => i === 52 ? 'gold:17' : 'gold:1'),
    sections: new Map([['1.1', { index: '1.1', rewards: { factionUnlock: 'Wardens' } }]]),
    campaign: { factions: ['Wardens'], reputationSections: [{ faction: 'Wardens', value: 3, section: '1.1', requires: ['S1'] }] },
    pets: [], trials: [], challenges: [], favors: [],
    scenarioRewards: new Map([['S1', { rewards: { reputationFactions: ['Wardens:3'] } }]]),
    labels: { personalQuests: {}, battleGoals: {}, pets: {}, trials: {}, challenges: {}, favors: {}, treasures: {}, factions: { Wardens: 'Wardens' }, achievements: {} },
  },
});
const party: ImportedParty = {
  campaign: 'Test', reputation: 2, prosperityXp: 3,
  members: [{ classId: 'TestID', name: 'Ada', level: 1, xp: 40, gold: 30, ownedCards: [1, 2, 3, 4, 5, 6, 7], handCards: [1, 2, 3, 4], perks: [], items: ['1'] }],
};
const campaign: ImportedCampaign = {
  campaign: 'Test', prosperityXp: 3, reputation: 2, partyGold: 0, donations: 0,
  quests: [{ quest: 'Q1', scenario: 'S1', status: 'available' }, { quest: 'Q2', scenario: 'S2', status: 'locked' }],
  achievements: [{ id: 'A', name: 'A Map', type: 'Campaign', achieved: true, state: 3 }, { id: 'T', name: 'Trophy', type: 'Trophy', achieved: true, state: 3 }],
  retired: [], partyItems: [], merchantStock: [],
};
const seed = () => seedFromImport(party, campaign);
const ada = (s: CampaignState) => s.members[0];
const run = (s: CampaignState, ...actions: CampaignAction[]) => actions.reduce((acc, a) => applyCampaign(acc, a, rules).state, s);

test('level thresholds follow the GH character and prosperity tables', () => {
  expect([0, 44, 45, 94, 95, 149, 150, 499, 500, 9999].map(levelForXp)).toEqual([1, 1, 2, 2, 3, 3, 4, 8, 9, 9]);
  expect([0, 3, 4, 8, 9, 64].map(prosperityLevel)).toEqual([1, 1, 2, 2, 3, 9]);
  expect(maxHp(files.classes[0], 3)).toBe(11);
  expect([1, 2, 3, 4, 9].map(smallItemSlots)).toEqual([1, 1, 2, 2, 5]);
  expect(sellPrice({ cost: 25 })).toBe(12);
});

test('level-up offers unowned cards up to the new level and never X or level-1 cards', () => {
  expect(levelUpChoices(cards, 'TestID', [1, 2, 3, 4, 5, 6, 7], 2).map(c => c.id)).toEqual([8, 9]);
  expect(levelUpChoices(cards, 'TestID', [1, 2, 3, 4, 5, 6, 7, 8], 4).map(c => c.id)).toEqual([9, 10, 11]);
});

test('levelling up needs the XP, adds one card and one perk, and is logged', () => {
  const s = seed();
  expect(() => applyCampaign(s, { type: 'level-up', member: ada(s).id, card: 8, perk: 'Test01' }, rules)).toThrow(/needs 45 XP/);
  const rich = run(s, { type: 'record-scenario', scenario: 'S1', success: true, results: { [ada(s).id]: { xp: 5, gold: 3, checks: 0 } }, unlock: ['S2'], prosperity: 1, reputation: 0 });
  expect(ada(rich).xp).toBe(45);
  expect(rich.scenarios).toEqual({ S1: 'completed', S2: 'available' });
  expect(() => applyCampaign(rich, { type: 'level-up', member: ada(rich).id, card: 10, perk: null }, rules)).toThrow(/level 2 or lower/);
  const { state: up, event } = applyCampaign(rich, { type: 'level-up', member: ada(rich).id, card: 8, perk: 'Test03' }, rules);
  expect(ada(up)).toMatchObject({ level: 2, perkPoints: 0, perks: { Test03: 1 } });
  expect(ada(up).ownedCards).toContain(8);
  expect(event).toBe('Ada reached level 2 (9 HP): added Card 8, perk “perk Test03”.');
  expect(() => applyCampaign(up, { type: 'level-up', member: ada(up).id, card: 9, perk: null }, rules)).toThrow(/needs 95 XP/);
});

test('three battle-goal checks earn a perk; boxes and locked removals are enforced', () => {
  let s = seed();
  expect(() => run(s, { type: 'tick-perk', member: ada(s).id, perk: 'Test01' })).toThrow(/no perk to spend/);
  s = run(s, { type: 'record-scenario', scenario: 'S1', success: false, results: { [ada(s).id]: { xp: 0, gold: 0, checks: 2 } }, unlock: [], prosperity: 0, reputation: 0 });
  expect(ada(s)).toMatchObject({ checks: 2, perkPoints: 0 });
  expect(s.scenarios.S1).toBe('available');
  s = run(s, { type: 'record-scenario', scenario: 'S1', success: false, results: { [ada(s).id]: { xp: 0, gold: 0, checks: 4 } }, unlock: [], prosperity: 0, reputation: 0 });
  expect(ada(s)).toMatchObject({ checks: 0, perkPoints: 2 });
  s = run(s, { type: 'tick-perk', member: ada(s).id, perk: 'Test02' });
  expect(() => run(s, { type: 'tick-perk', member: ada(s).id, perk: 'Test02' })).toThrow(/no box left/);
  // Test01 removes two -1s per tick; a third tick would need -1s the deck no longer has.
  const deck = rules.deckFor('TestID', { Test01: 2, Test02: 1 });
  expect(deck.cards.filter(c => c === 'M1')).toHaveLength(1);
  expect(deck.cards.filter(c => c === 'M2')).toHaveLength(0);
  expect(deck.cards).toHaveLength(20 - 4 - 1 + 1);
  expect(modifierDeck(rules.standardDeck, [perk('X', 9, [], ['M2'])], { X: 2 }).problems).toHaveLength(1);
});

test('hand and equipment checks follow hand size, level and slots', () => {
  const byId = new Map(cards.map(c => [c.id, c]));
  expect(handProblems([1, 2, 3, 4], [1, 2, 3, 4, 5], byId, 4, 1)).toEqual([]);
  expect(handProblems([1, 2, 3], [1, 2, 3, 4, 5], byId, 4, 1)).toEqual(['Choose 4 cards (3 chosen).']);
  expect(handProblems([1, 2, 3, 8], [1, 2, 3, 8], byId, 4, 1)[0]).toMatch(/above level 1/);
  expect(handProblems([1, 2, 3, 12], [1, 2, 3], byId, 4, 1)[0]).toMatch(/not owned/);
  expect(equipProblems([files.items[1], files.items[2]], 1)).toEqual(['More than 1 small items at level 1.']);
  expect(equipProblems([files.items[1], files.items[2]], 3)).toEqual([]);
});

test('items: buying costs gold, selling pays half, duplicates and debt are refused', () => {
  const s = seed();
  const id = ada(s).id;
  const bought = run(s, { type: 'buy', member: id, item: '2' });
  expect(ada(bought)).toMatchObject({ gold: 15, items: ['1', '2'] });
  expect(() => run(bought, { type: 'buy', member: id, item: '2' })).toThrow(/already owns/);
  expect(() => run(bought, { type: 'buy', member: id, item: '1' })).toThrow(/already owns/);
  expect(() => run(bought, { type: 'buy', member: id, item: '3', price: 99 })).toThrow(/costs 99/);
  const sold = run(bought, { type: 'sell', member: id, item: '1' });
  expect(ada(sold)).toMatchObject({ gold: 25, items: ['2'], equipped: [] });
  expect(() => run(sold, { type: 'gold', member: id, delta: -26 })).toThrow(/only 25/);
});

test('history replays, rolls back as a new revision and greys out the abandoned branch', () => {
  const base = seed();
  const id = ada(base).id;
  const journal: CampaignJournal = { base, commands: [] };
  const push = (action: CampaignAction) => journal.commands.push({ id: crypto.randomUUID(), seat: 0, revision: journal.commands.length, action });
  push({ type: 'gold', member: id, delta: 5 });
  push({ type: 'gold', member: id, delta: 7 });
  push({ type: 'rollback', to: 1 });
  push({ type: 'set-hand', member: id, cards: [4, 5, 6, 7] });
  const history = replayCampaign(journal, rules);
  expect(history.map(r => ada(r.state).gold)).toEqual([30, 35, 42, 35, 35]);
  expect([...activeRevisions(history)].sort()).toEqual([0, 1, 3, 4]);
  expect(ada(history[4].state).hand).toEqual([4, 5, 6, 7]);
  expect(() => step(history, { id: 'x', seat: 1, revision: 2, action: { type: 'gold', member: id, delta: 1 } }, rules)).toThrow(/changed/);
  // Backup files round-trip and are replayed on import.
  const restored = importFile(exportFile(journal), rules);
  expect(replayCampaign(restored, rules).map(r => r.state)).toEqual(history.map(r => r.state));
  expect(() => importFile('{"format":"libregloom-campaign-journal","base":{}}', rules)).toThrow(/rejected/);
  const broken = JSON.parse(exportFile(journal));
  broken.commands[3].action.cards = [1, 2, 3, 99];
  expect(() => importFile(JSON.stringify(broken), rules)).toThrow(/not owned/);
});

test('manual overrides set any field but keep the state valid', () => {
  const s = seed();
  const { state, event } = applyCampaign(s, { type: 'override', path: 'members/0/xp', value: 200, note: 'scenario 5 by hand' }, rules);
  expect(ada(state).xp).toBe(200);
  expect(event).toContain('members/0/xp = 200');
  expect(() => applyCampaign(s, { type: 'override', path: 'members/0/level', value: 12 }, rules)).toThrow(/level must be/);
  expect(() => applyCampaign(s, { type: 'override', path: 'reputation', value: 'lots' }, rules)).toThrow(/whole number/);
  expect(setPath({ a: { b: 1 } }, 'a/c', 2)).toEqual({ a: { b: 1, c: 2 } });
  expect(validateState(s)).toBeNull();
});

test('seeding keeps earned achievements, drops trophies and builds the table loadout', () => {
  const s = seed();
  expect(s.achievements.map(a => a.id)).toEqual(['A']);
  expect(s).toMatchObject({ prosperityXp: 3, reputation: 2, scenarios: { S1: 'available', S2: 'locked' } });
  const loadout = partyLoadout(run(s, { type: 'override', path: 'members/0/perks', value: { Test03: 1 } }), rules);
  expect(loadout.members[0]).toMatchObject({ name: 'Ada', maxHp: 8, handSize: 4, problems: [] });
  expect(loadout.members[0].hand.map(c => c.id)).toEqual([1, 2, 3, 4]);
  expect(loadout.members[0].modifierDeck.filter(c => c === 'P1')).toHaveLength(7);
  expect(loadout.members[0].items.map(i => i.name)).toEqual(['Boots']);
});

test('numbered treasures and scenario faction rewards apply through the campaign record', () => {
  const initial = seed();
  const id = ada(initial).id;
  const won = applyCampaign(initial, {
    type: 'record-scenario', scenario: 'S1', success: true, results: { [id]: { xp: 0, gold: 0, checks: 0 } },
    treasures: [], unlock: [], prosperity: 0, reputation: 0, applyRewards: true,
  }, progressRules).state;
  expect(won.factions).toEqual({ Wardens: 3 });
  expect(won.factionUnlocks).toEqual(['Wardens']);
  expect(won.sectionsRead).toEqual(['1.1']);
  expect(treasureText(progressRules, '53')).toBe('17 gold');

  const looted = applyCampaign(won, { type: 'treasure', treasure: '53', member: id }, progressRules).state;
  expect(looted.treasures).toContain('53');
  expect(ada(looted).gold).toBe(47);
});

test('decoding helpers: perk boxes, modifier labels, quest states', () => {
  const text = new Localizer(['PERK_T_01,Consistency\nPERK_T_01_Desc,"Remove two <color=""purple"">-1</color> cards"\n']);
  expect(readPerk({ ID: 'T01', CharacterID: 'TID', Name: 'PERK_T_01', Description: 'PERK_T_01_Desc', Available: 2, CardsToRemove: ['M1', 'M1'] }, text))
    .toMatchObject({ name: 'Consistency', text: 'Remove two -1 cards', available: 2, remove: ['M1', 'M1'], add: [] });
  expect(readModifier({ Name: 'AMC_Wound_P1', MathModifier: '+1', AbilityOverrides: { NegCon: { ParentName: 'x', Conditions: ['Wound'] } } }).label).toBe('+1 Wound');
  expect(readModifier({ Name: 'AMC_Muddle_R', MathModifier: '+0', Rolling: true, AbilityOverrides: { NegCon: { Conditions: ['Muddle'] } } }).label).toBe('Rolling Muddle');
  expect(readModifier({ Name: 'AMC_Heal2_P1', MathModifier: '+1', Abilities: { HealAbility: { Heal: 2 } } }).label).toBe('+1 Heal 2');
  expect(readModifier({ Name: 'AMC_Basic_T2', MathModifier: '*2', Shuffle: true })).toMatchObject({ label: 'x2', shuffle: true });
  expect([1, 2, 3, 4, 0].map(questStatus)).toEqual(['locked', 'available', 'available', 'completed', 'locked']);
  // Digital keeps every perk box; only IsActive ones are ticks.
  const member = readMember({
    $type: 'CMapCharacter', CharacterID: 'TID', CharacterName: 'Ada', Level: 2, EXP: 50, m_CharacterGold: 3,
    OwnedAbilityCardIDs: [1], HandAbilityCardIDs: [1], PerkPoints: 1, PerkChecks: 2, BattleGoalPerks: 1,
    Perks: [{ $type: 'CharacterPerk', PerkID: 'T01', IsActive: true }, { $type: 'CharacterPerk', PerkID: 'T02', IsActive: false }, { $type: 'CharacterPerk', PerkID: 'T01', IsActive: true }],
    EquippedItems: [{ $type: 'CItem', ID: 7 }], BoundItems: [{ $type: 'CItem', ID: 20 }],
  });
  expect(member).toMatchObject({ perks: ['T01', 'T01'], items: ['7'], boundItems: ['20'], perkPoints: 1, perkChecks: 2 });
});

// ---- the group's real import ---------------------------------------------------

const cache = process.env.LIBREGLOOM_DIGITAL_CACHE ?? join(homedir(), '.cache/libregloom/digital');
const hasImport = existsSync(join(cache, 'perks.json')) && existsSync(join(cache, 'campaign.json'));
test.describe('Buck Breakers import', () => {
  test.skip(!hasImport, 'no importer-4 private Digital import on this machine');
  const read = <V>(f: string): V => JSON.parse(readFileSync(join(cache, f), 'utf8'));

  test('perk ticks, items and campaign fields decode as Digital shows them', () => {
    const party = read<ImportedParty>('party.json');
    const perks = new Map(read<ImportedPerk[]>('perks.json').map(p => [p.id, p]));
    const items = new Map(read<{ id: string; name: string }[]>('items.json').map(i => [i.id, i]));
    const camp = read<ImportedCampaign>('campaign.json');
    const sneed = party.members.find(m => m.name === 'Sneed')!;
    // The save holds one entry per perk box (15 for Tinkerer); five are ticked.
    expect([...perks.values()].filter(p => p.classId === 'TinkererID').reduce((n, p) => n + p.available, 0)).toBe(15);
    expect(sneed.perks.sort()).toEqual(['Tinkerer01', 'Tinkerer01', 'Tinkerer03', 'Tinkerer06', 'Tinkerer10']);
    expect(sneed.items.map(id => items.get(id)?.name)).toContain('Throwing Hammer');
    const spike = party.members.find(m => m.name === 'Spike')!;
    expect(spike.boundItems?.map(id => items.get(id)?.name)).toEqual(['Minor Mana Potion', 'Leather Armor']);
    expect(party.roster?.map(m => m.name)).toEqual(expect.arrayContaining(['Sneed', 'Spike', 'Chucker', 'Crim', 'El Ratto']));
    const status = (s: string) => camp.quests.find(q => q.scenario === s)?.status;
    expect(status('Scenario_Campaign_001')).toBe('completed');
    expect(status('Scenario_JOTL_006_CorruptedResearch')).toBe('completed');
    expect(status('Scenario_JOTL_008_HiddenTumor')).toBe('available');
    expect(camp.achievements.filter(a => a.achieved && a.type === 'Campaign').map(a => a.name)).toEqual(['A Map To Treasure']);
    // Every ticked perk applies to the standard deck without a locked removal.
    const files = {
      classes: read<ImportFiles['classes']>('classes.json'), cards: read<ImportFiles['cards']>('cards.json'), items: read<ImportFiles['items']>('items.json'),
      perks: [...perks.values()], modifiers: read<ImportFiles['modifiers']>('modifiers.json'), scenarios: read<ImportFiles['scenarios']>('scenarios/index.json'),
    };
    const real = buildRules(files);
    const loadout = partyLoadout(seedFromImport(party, camp), real);
    expect(loadout.members.map(m => [m.name, m.maxHp, m.hand.length, m.problems])).toEqual([
      ['Sneed', 11, 12, []], ['Spike', 14, 10, []], ['Chucker', 11, 10, []],
    ]);
    expect(loadout.members[0].modifierDeck).toHaveLength(20 - 4 + 2 + 3 + 1);
  });
});
