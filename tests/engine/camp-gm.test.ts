// Camp round 7: level up, perk marks from checkmarks, renaming, the host's own corrections (GM mode), and the files
// that carry a party out and back (JSON or a zip of JSON, partial, previewed, refused when they do not parse).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { bundledJournal, bundledRules, bundledState, bundledReopen, bundledTable } from '../../src/camp/bundled';
import { openCamp } from '../../src/camp/host';
import { buildExport, importAction, planImport, readExport, tryAction, type ImportPick } from '../../src/camp/exchange';
import { memberView } from '../../src/camp/view';
import { MAX_CHECKMARKS } from '../../src/campaign/rules';
import { applyCampaign, levelUpStatus, replayCampaign, type CampaignAction, type CampaignState } from '../../src/campaign/state';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const rules = bundledRules();
const V = 'lantern-vessa-thornwick', O = 'grave-orrin-ashgrove', M = 'tide-mirelle-dunmore', T = 'ember-tallow';
const run = (s: CampaignState, a: CampaignAction) => applyCampaign(s, a, rules);
const member = (s: CampaignState, id: string) => s.members.find(m => m.id === id)!;

test('level up: the experience must reach the next level, the new card must be of the class and the new level, a perk mark comes with it', () => {
  let s = bundledState();
  const v = member(s, V);
  assert.equal(levelUpStatus(s, v, rules).ok, false);
  assert.throws(() => run(s, { type: 'level-up', member: V, card: 100, perk: null }), /needs 150 XP/);
  s = run(s, { type: 'gm-member', member: V, fields: { xp: 150 } }).state;
  const view = memberView(member(s, V), rules, s);
  assert.equal(view.levelUp!.ok, true);
  assert.equal(view.levelUp!.newLevel, 4);
  assert.equal(view.levelUp!.newHp, member(s, V).level === 3 ? rules.classes.get('lantern')!.health[3] : 0);
  assert.equal(view.levelUp!.choices.length, 0, 'Vessa owns every card of her class already');
  // A character with cards left to choose: Tallow (level 1) with the experience for level 2.
  s = run(s, { type: 'gm-member', member: T, fields: { xp: 45 } }).state;
  const t = memberView(member(s, T), rules, s);
  assert.deepEqual(t.levelUp!.choices.map(c => c.level), [2, 2], 'the two level 2 cards of the class');
  assert.throws(() => run(s, { type: 'level-up', member: T, card: 100, perk: null }), /Choose a new/, 'a card of another class is refused');
  assert.throws(() => run(s, { type: 'level-up', member: T, card: 508, perk: null }), /Choose a new/, 'a level 3 card is too high for level 2');
  const up = run(s, { type: 'level-up', member: T, card: t.levelUp!.choices[0].id, perk: 'ember-p3' });
  const after = member(up.state, T);
  assert.equal(after.level, 2);
  assert.equal(after.ownedCards.includes(t.levelUp!.choices[0].id), true);
  assert.equal(after.perks['ember-p3'], 1, 'the perk was marked at once');
  assert.equal(after.perkPoints, 0, 'the mark was spent');
  assert.equal(after.xp, 45, 'the experience total does not reset');
  const keep = run(s, { type: 'level-up', member: T, card: t.levelUp!.choices[1].id, perk: null });
  assert.equal(member(keep.state, T).perkPoints, 1, 'or the mark is kept for later');
  assert.match(up.event, /reached level 2/);
});

test('three battle-goal checkmarks give a perk mark; the track holds 18, so six marks at most come from battle goals', () => {
  let s = bundledState();
  const scenario = (checks: number) => ({ type: 'record-scenario', scenario: 'salt-vault', success: true, results: { [M]: { xp: 0, gold: 0, checks } }, unlock: [], prosperity: 0, reputation: 0 }) as CampaignAction;
  assert.deepEqual([member(s, M).checks, member(s, M).perkPoints], [2, 0]);
  s = run(s, scenario(2)).state;
  let m = member(s, M);
  assert.deepEqual([m.checks, m.checksTotal, m.perkPoints], [1, 4, 1], '2 + 2 checkmarks: one mark, one left over');
  for (let i = 0; i < 6; i++) s = run(s, scenario(3)).state;
  m = member(s, M);
  assert.equal(m.checksTotal, MAX_CHECKMARKS, 'the track is full at 18');
  assert.equal(m.perkPoints, 6, 'six marks from battle goals, no more');
  s = run(s, scenario(3)).state;
  assert.equal(member(s, M).perkPoints, 6);
  const view = memberView(member(s, M), rules, s);
  assert.deepEqual([view.checksTotal, view.maxChecks], [18, 18]);
});

test('renaming changes the name and nothing else; the id stays', () => {
  const s = bundledState();
  const r = run(s, { type: 'rename', member: V, name: '  Vessa   of   the  Road ' });
  assert.equal(member(r.state, V).name, 'Vessa of the Road');
  assert.equal(member(r.state, V).id, V);
  assert.match(r.event, /Vessa Thornwick is now called Vessa of the Road/);
  assert.throws(() => run(s, { type: 'rename', member: V, name: '   ' }), /Give the character a name/);
  assert.throws(() => run(s, { type: 'rename', member: 'nobody', name: 'x' }), /Unknown character/);
});

test('GM edits: any field of a character, each checked against the class and the box', () => {
  const s0 = bundledState();
  const gm = (fields: object) => run(s0, { type: 'gm-member', member: V, fields } as CampaignAction);
  const r = gm({ level: 5, xp: 210, gold: 7, checks: 1, checksTotal: 4, perkPoints: 3, notes: 'owes the harbourmaster' });
  const m = member(r.state, V);
  assert.deepEqual([m.level, m.xp, m.gold, m.checks, m.checksTotal, m.perkPoints, m.notes], [5, 210, 7, 1, 4, 3, 'owes the harbourmaster']);
  assert.match(r.event, /^GM edit on Vessa Thornwick: level 3 → 5/);
  // Perks: boxes and sheet.
  assert.deepEqual(member(gm({ perks: { 'lantern-p1': 1, 'lantern-p3': 1 } }).state, V).perks, { 'lantern-p1': 1, 'lantern-p3': 1 });
  assert.throws(() => gm({ perks: { 'lantern-p1': 2 } }), /has only 1 box/);
  assert.throws(() => gm({ perks: { 'grave-p1': 1 } }), /not on the Lanternbearer sheet/);
  assert.throws(() => gm({ perks: { nonsense: 1 } }), /not a perk/);
  // Cards: class, ownership, hand size.
  assert.throws(() => gm({ ownedCards: [300] }), /not a Lanternbearer card/);
  assert.throws(() => gm({ ownedCards: [100, 100] }), /twice/);
  assert.throws(() => gm({ ownedCards: [9999] }), /not in this box/);
  assert.throws(() => gm({ hand: [100, 101, 102, 103, 104, 105] }), /at most 5/);
  const fewer = member(gm({ ownedCards: [100, 101, 102] }).state, V);
  assert.deepEqual(fewer.hand, [100, 101, 102], 'a hand loses cards the character no longer owns');
  assert.throws(() => gm({ hand: [100, 108], ownedCards: [100, 101] }), /does not own/);
  // Items.
  const items = member(gm({ items: ['it-cap', 'it-axe', 'it-axe'], equipped: ['it-cap'] }).state, V);
  assert.deepEqual([items.items.length, items.equipped], [3, ['it-cap']]);
  assert.throws(() => gm({ items: ['it-cap', 'it-nope'] }), /not an item/);
  assert.throws(() => gm({ items: ['it-cap'], equipped: ['it-axe'] }), /owns/);
  // Whole-number and range checks.
  assert.throws(() => gm({ level: 10 }), /Level must be 1 to 9/);
  assert.throws(() => gm({ gold: -1 }), /Gold/);
  assert.throws(() => gm({ gold: 1.5 }), /Gold/);
  assert.throws(() => gm({ checks: 3 }), /Checkmarks toward a perk/);
  assert.throws(() => gm({ checksTotal: 19 }), /Checkmarks/);
  assert.throws(() => gm({ classId: 'tide' }), /not a field/);
  assert.throws(() => gm({ id: 'x' }), /not a field/);
  assert.equal(gm({ gold: member(s0, V).gold }).event, '', 'no change, no line');
  // Retired characters can be edited too, and brought back.
  const back = run(s0, { type: 'gm-member', member: 'grave-old-hob', fields: { retired: false } });
  assert.equal(member(back.state, 'grave-old-hob').retired, false);
});

test('GM edits on the campaign: its counters, notes and the scenario map', () => {
  const s = bundledState();
  const r = run(s, { type: 'gm-campaign', fields: { name: 'The Long Salt Road', prosperityXp: 12, reputation: -3, partyGold: 40, notes: 'harbour is quiet', scenarios: { 'salt-vault': 'completed', 'zoo/monster-tie': 'locked' } } });
  assert.deepEqual([r.state.name, r.state.prosperityXp, r.state.reputation, r.state.partyGold, r.state.scenarios['salt-vault']], ['The Long Salt Road', 12, -3, 40, 'completed']);
  assert.throws(() => run(s, { type: 'gm-campaign', fields: { reputation: 21 } }), /-20 to 20/);
  assert.throws(() => run(s, { type: 'gm-campaign', fields: { scenarios: { nowhere: 'locked' } } }), /Unknown scenario/);
  assert.throws(() => run(s, { type: 'gm-campaign', fields: { scenarios: { 'salt-vault': 'won' } } as never }), /locked, available or completed/);
  assert.throws(() => run(s, { type: 'gm-campaign', fields: { members: [] } as never }), /not a campaign field/);
});

test('the camp lets the owner level up and rename, the host do the rest, and nobody else do either', async () => {
  const room = 'gm-room';
  let party = bundledJournal();
  const camp = openCamp({ room, edition: 'bundled', rules, party: { load: () => party, save: j => { party = j; } }, hostName: 'Hiral',
    openTable: async (p, s) => bundledTable(p, s), reopenTable: async j => bundledReopen(j), outcome: () => null, closeTable: () => {} });
  const notes: string[] = [];
  camp.attach({ startTable() {}, endTable() {}, note: t => notes.push(t), refresh() {} });
  camp.hooks.joined(1, 'Vessa'); camp.hooks.joined(2, 'Orrin');
  await camp.hooks.apply(0, { type: 'assign', member: V, to: 1 });
  const edit = (seat: number, action: CampaignAction) => camp.hooks.apply(seat, { type: 'edit', action });
  await edit(1, { type: 'rename', member: V, name: 'Vessa the Bold' });
  assert.equal(camp.campaign.members.find(m => m.id === V)!.name, 'Vessa the Bold');
  await assert.rejects(edit(2, { type: 'rename', member: V, name: 'Mine now' }), /or the host can change/);
  await assert.rejects(edit(1, { type: 'gm-member', member: V, fields: { gold: 999 } }), /Only the host can make GM edits/);
  await assert.rejects(edit(1, { type: 'gm-campaign', fields: { partyGold: 9 } }), /Only the host/);
  await edit(0, { type: 'gm-member', member: V, fields: { xp: 150, gold: 5 } });
  await assert.rejects(edit(2, { type: 'level-up', member: V, card: 100, perk: null }), /or the host can change/);
  await assert.rejects(edit(1, { type: 'level-up', member: V, card: 100, perk: null }), /Choose a new|already|not/);
  // The camp's view says what a level up would do, and the host's copy alone carries what its corrections need.
  const guest = camp.hooks.view(1), host = camp.hooks.view(0);
  assert.equal(guest.gm, undefined);
  assert.ok(host.gm && host.gm.cards.lantern.length === 9 && host.gm.items.length > 5);
  assert.equal(guest.members.find(m => m.id === V)!.levelUp!.ok, true);
  assert.ok(notes.some(n => /now called Vessa the Bold/.test(n)), 'a rename is told to the table');
  // Every change is a logged command: the campaign replays to the same state.
  assert.equal(replayCampaign(party, rules).at(-1)!.state.members.find(m => m.id === V)!.xp, 150);
});

// ---- files ---------------------------------------------------------------------------------------------------------------

const file = (name: string, text: string | Uint8Array) => ({ name, bytes: typeof text === 'string' ? strToU8(text) : text });

test('a character file round-trips, and its diff against the camp names what would change', () => {
  const s = bundledState();
  const out = buildExport(s, { characters: [V], campaign: false, zip: false });
  assert.match(out.name, /^vessa-thornwick-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(out.type, 'application/json');
  // Edit it offline: a level, some gold, a new item, a perk off.
  const edited = JSON.parse(new TextDecoder().decode(out.bytes));
  edited.member.level = 4; edited.member.gold = 99; edited.member.items.push('it-hook'); delete edited.member.perks['lantern-p2'];
  const imported = readExport([file('vessa.json', JSON.stringify(edited))], rules);
  assert.deepEqual(imported.problems, []);
  const plan = planImport(s, imported, rules);
  assert.equal(plan.characters.length, 1);
  const c = plan.characters[0];
  assert.equal(c.kind, 'existing');
  assert.deepEqual(c.changes.map(x => x.field).sort(), ['gold', 'items', 'level', 'perks']);
  assert.deepEqual(c.changes.find(x => x.field === 'items')!.detail, ['+ Boathook']);
  assert.deepEqual(c.changes.find(x => x.field === 'perks')!.detail, ['− Replace one -1 card with one +1 card']);
  assert.deepEqual([c.changes.find(x => x.field === 'gold')!.from, c.changes.find(x => x.field === 'gold')!.to], ['53', '99']);
  // Take only the gold and the level.
  const pick: ImportPick = { characters: { [V]: ['gold', 'level'] }, campaign: [] };
  const action = importAction(s, imported, pick)!;
  assert.equal(tryAction(s, action, rules), null);
  const next = applyCampaign(s, action, rules).state;
  assert.deepEqual([member(next, V).level, member(next, V).gold, member(next, V).items.length, member(next, V).perks['lantern-p2']], [4, 99, 6, 1], 'only the chosen fields moved');
  assert.match(applyCampaign(s, action, rules).event, /^1 change applied/);
  assert.equal(importAction(s, imported, { characters: {}, campaign: [] }), null, 'choosing nothing does nothing');
});

test('a zip of JSON files carries the campaign and each character; a hand-edited character wins over the campaign file', () => {
  const s = bundledState();
  const out = buildExport(s, { characters: s.members.map(m => m.id), campaign: true, zip: true });
  assert.equal(out.type, 'application/zip');
  assert.match(out.name, /\.zip$/);
  // Edit one character's file inside the zip, as someone with a text editor would.
  const files = unzipSync(out.bytes);
  assert.ok(files['campaign.json'] && Object.keys(files).filter(f => f.startsWith('characters/')).length === 6);
  const key = Object.keys(files).find(f => /orrin/.test(f))!;
  const orrin = JSON.parse(strFromU8(files[key])); orrin.member.gold = 777;
  files[key] = strToU8(JSON.stringify(orrin));
  const imported = readExport([file('party.zip', zipSync(files))], rules);
  assert.equal(imported.members.length, 6);
  assert.equal(imported.members.find(m => m.id === O)!.gold, 777);
  assert.equal(imported.campaign!.name, 'The Salt Road');
  const plan = planImport(s, imported, rules);
  assert.deepEqual(plan.characters.filter(c => c.changes.length).map(c => c.id), [O], 'only the edited character differs');
  assert.deepEqual(plan.campaign, [], 'and the campaign agrees');
  // Campaign file alone, with the campaign changed and a character that is new.
  const state2 = { ...s, name: 'Renamed', partyGold: 50, members: [...s.members, { ...member(s, V), id: 'lantern-new-one', name: 'New One' }] };
  const imp2 = readExport([file('camp.json', JSON.stringify(state2))], rules);
  const plan2 = planImport(s, imp2, rules);
  assert.deepEqual(plan2.campaign.map(c => c.field).sort(), ['name', 'partyGold']);
  assert.equal(plan2.characters.find(c => c.id === 'lantern-new-one')!.kind, 'new');
  const action = importAction(s, imp2, { characters: { 'lantern-new-one': 'new' }, campaign: ['partyGold'] })!;
  const next = applyCampaign(s, action, rules).state;
  assert.equal(next.partyGold, 50);
  assert.equal(next.name, 'The Salt Road', 'the campaign name was not chosen');
  assert.equal(member(next, 'lantern-new-one').name, 'New One');
  assert.equal(member(next, 'lantern-new-one').active, false, 'a character brought in starts on the bench');
  assert.throws(() => applyCampaign(next, action, rules), /already here/, 'it cannot be brought in twice');
});

test('files that do not parse are refused with a message that says what was wrong', () => {
  const s = bundledState();
  const read = (name: string, text: string | Uint8Array) => readExport([file(name, text)], rules);
  assert.throws(() => read('x.json', '{not json'), /not JSON/);
  assert.throws(() => read('x.json', '[1,2]'), /should be an object/);
  assert.throws(() => read('x.json', '{"format":"something-else"}'), /not a Libregloom file. Expected a campaign file/);
  assert.throws(() => read('x.json', JSON.stringify({ format: 'libregloom-character', version: 2, member: {} })), /newer Libregloom/);
  assert.throws(() => read('x.json', JSON.stringify({ format: 'libregloom-character', member: { id: 'a' } })), /name is missing|a character was refused/);
  assert.throws(() => read('x.json', JSON.stringify({ format: 'libregloom-character', member: { ...member(s, V), level: 12 } })), /level must be a whole number/);
  assert.throws(() => read('x.json', JSON.stringify({ format: 'libregloom-character', member: { ...member(s, V), perks: { a: -1 } } })), /perk count/);
  assert.throws(() => read('x.json', JSON.stringify({ format: 'libregloom-character', member: { ...member(s, V), ownedCards: ['a'] } })), /Cards are listed by number/);
  assert.throws(() => read('x.json', JSON.stringify({ ...s, partyGold: 'lots' })), /partyGold must be a whole number/);
  assert.throws(() => read('x.zip', new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])), /could not be unzipped/);
  assert.throws(() => read('x.zip', zipSync({ 'notes.txt': strToU8('hi') })), /holds no .json files/);
  assert.throws(() => read('x.json', 'x'.repeat(9 * 1024 * 1024)), /larger than 8 MB/);
  // A bad entry among good ones is named and the good ones are kept.
  const mixed = readExport([file('a.json', JSON.stringify({ format: 'libregloom-character', member: member(s, V) })), file('b.json', 'oops')], rules);
  assert.equal(mixed.members.length, 1);
  assert.match(mixed.problems.join(' '), /b\.json: not JSON/);
  // A character of a class this box does not have, or under the id of another class, is shown but cannot be taken.
  const alien = readExport([file('c.json', JSON.stringify({ format: 'libregloom-character', member: { ...member(s, V), id: 'x-1', classId: 'nope' } })), file('d.json', JSON.stringify({ format: 'libregloom-character', member: { ...member(s, V), classId: 'tide' } }))], rules);
  const plan = planImport(s, alien, rules);
  assert.deepEqual(plan.characters.map(c => c.kind), ['blocked', 'blocked']);
  assert.match(plan.characters[0].blocked!, /not in this box/);
  assert.match(plan.characters[1].blocked!, /is a Lanternbearer; the file's is a Tidecaller/);
  // A change that breaks the box's rules is caught before anything is applied.
  const bad = readExport([file('e.json', JSON.stringify({ format: 'libregloom-character', member: { ...member(s, V), ownedCards: [100, 300] } }))], rules);
  const action = importAction(s, bad, { characters: { [V]: ['ownedCards'] }, campaign: [] })!;
  assert.match(tryAction(s, action, rules)!, /not a Lanternbearer card/);
});

test('the party page’s own backup can be read back, to its last state', () => {
  const journal = bundledJournal();
  const text = JSON.stringify({ format: 'libregloom-campaign-journal', version: 1, base: journal.base, commands: [
    { id: 'a', seat: 0, revision: 0, action: { type: 'gold', member: V, delta: 10 } }] });
  const imported = readExport([file('backup.json', text)], rules);
  assert.equal(imported.members.find(m => m.id === V)!.gold, member(journal.base, V).gold + 10);
  assert.throws(() => readExport([file('b.json', JSON.stringify({ format: 'libregloom-campaign-journal', base: journal.base, commands: [{ id: 'a', seat: 0, revision: 0, action: { type: 'gold', member: V, delta: -9999 } }] }))], rules), /does not replay/);
});
