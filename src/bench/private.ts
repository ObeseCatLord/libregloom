// Bench states over a private import. The states are only names (an edition, a scenario number, class ids): the
// table is built from the import this machine serves, at the moment the state opens. Where there is no import the
// state opens the lobby's "No private import" page instead, so nothing here carries game data.
import { assetFetch } from '../assets/fetch';
import { buildRules, fetchImport, type CampaignRules } from '../campaign/data';
import { importedJournal, seatMembers } from '../camp/table';
import { newCampaignKind, recruitParty } from '../camp/new-campaign';
import { importBase } from '../edition';
import type { Journal } from '../play/rules';
import { BENCH_SCHEMA, type BenchSession, type BenchTable, type ImportSource } from './state';

const GROUP = 'Private import';
const NAMES = ['Brin', 'Tessa', 'Pike', 'Odo'];

const table = (id: string, title: string, label: string, source: ImportSource): BenchTable =>
  ({ schema: BENCH_SCHEMA, kind: 'table', id, group: GROUP, title, label, source: { import: source }, steps: [{ solo: true }], monsters: 'run', ui: { gm: false } });

const CLASSES = ['bruiser', 'spellweaver', 'silent-knife', 'cragheart'];
const gh2e = (scenario: string, n: number): ImportSource => ({ edition: 'gh2e', scenario, classes: CLASSES.slice(0, n) });

export const privateStates: (BenchTable | BenchSession)[] = [
  table('gh2e-1-two', 'GH2E scenario 1, two characters', 'The first scenario of a new Gloomhaven 2nd Edition campaign at two players: compare the first room, the starts and the monsters with the scenario book.', gh2e('1', 2)),
  table('gh2e-1-three', 'GH2E scenario 1, three characters', 'The same scenario at three players: the standees change, the map does not.', gh2e('1', 3)),
  table('gh2e-1-four', 'GH2E scenario 1, four characters', 'And at four players: the most monsters.', gh2e('1', 4)),
  table('gh2e-2-three', 'GH2E scenario 2, three characters', 'The second scenario at three players: the start room, the corridor and the main room.', gh2e('2', 3)),
  { schema: BENCH_SCHEMA, kind: 'session', id: 'gh2e-new-campaign', group: GROUP, title: 'A new GH2E campaign in camp', label: 'An empty party: only the six starting classes can be made, scenario 1 is the only one open.', scenario: 'camp',
    net: { mode: 'normal' }, camp: { view: 'host', peers: [], newCampaign: 'gh2e', steps: [] } },
];

/** Whether this machine serves an import of the edition. */
export async function hasImport(edition: string): Promise<boolean> {
  try { return (await assetFetch(`${importBase(edition)}manifest.json`)).ok; } catch { return false; }
}

/** The journal of an import source, or null when there is no import to build it from. */
export async function importedTable(source: ImportSource, seed = 7): Promise<Journal | null> {
  if (!await hasImport(source.edition)) return null;
  const kind = newCampaignKind(source.edition);
  if (!kind) throw Error(`${source.edition} has no new-campaign start.`);
  const rules: CampaignRules = buildRules(await fetchImport(importBase(source.edition)));
  const { state } = recruitParty(rules, kind, source.classes.map((classId, i) => ({ name: NAMES[i] ?? `Hero ${i + 1}`, classId })));
  const ids = state.members.map(m => m.id);
  const journal = importedJournal({ scenario: source.scenario, members: ids, assign: Object.fromEntries(ids.map(id => [id, 0])) }, seatMembers(state, rules, ids), source.edition, seed);
  journal.commands = [{ id: 'b0', revision: 0, seat: 0, action: { type: 'claim-all' } }];
  return journal;
}
