// A table on an imported scenario for a campaign made the way the camp makes one: the new-campaign start for the
// edition, characters recruited by class, and their loadouts seated. Node only; the sim and the tests share it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildRules, fetchImport, type CampaignRules } from '../../src/campaign/data';
import { step, type CampaignAction, type CampaignState, type Revision } from '../../src/campaign/state';
import { newCampaignKind, newCampaignState, recruitDefaults } from '../../src/camp/new-campaign';
import { importedJournal, seatMembers } from '../../src/camp/table';
import { loadContent, type Content } from '../../src/play/content';
import { createRules, type Action, type PlayState, type Rules } from '../../src/play/rules';
import { nodeFetch } from './node-fetch';

/** Campaign rules from an import directory, through the page's own loader with `fetch` pointed at the files. */
export async function importRules(dir: string): Promise<CampaignRules> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    try { return new Response(readFileSync(join(dir, String(url).replace(/^\/private\/[a-z0-9-]+\//, ''))), { status: 200 }); } catch { return new Response('', { status: 404 }); }
  }) as typeof fetch;
  try { return buildRules(await fetchImport('/private/import/')); } finally { globalThis.fetch = real; }
}

export interface Recruit { name: string; classId: string }

/** A new campaign of the edition with these characters recruited the way the camp does it. */
export function recruited(rules: CampaignRules, edition: string, who: Recruit[]): { state: CampaignState; history: Revision[] } {
  const kind = newCampaignKind(edition);
  if (!kind) throw Error(`${edition} has no new-campaign start.`);
  let history: Revision[] = [{ state: newCampaignState(rules, kind), event: 'start', parent: null }];
  who.forEach((r, i) => {
    const action = recruitDefaults(history.at(-1)!.state, rules, { type: 'recruit', name: r.name, classId: r.classId, gold: 0, player: `P${i + 1}` } as CampaignAction, kind);
    history = [...history, step(history, { id: `r${i}`, seat: i, revision: history.length - 1, action }, rules)];
  });
  return { state: history.at(-1)!.state, history };
}

export interface CampaignTable { content: Content; rules: Rules; history: PlayState[]; state: CampaignState; act(action: Action, seat?: number): PlayState; now(): PlayState }

/** A table on `scenario` with the recruits seated (hero i is who[i]); monsters run on their own and characters a step at a time. */
export async function openCampaignTable(dir: string, edition: string, scenario: string, who: Recruit[], seed = 1, rules?: CampaignRules): Promise<CampaignTable> {
  const campaign = rules ?? await importRules(dir);
  const { state } = recruited(campaign, edition, who);
  const ids = state.members.map(m => m.id);
  const members = seatMembers(state, campaign, ids);
  const content = await loadContent(nodeFetch(dir), scenario);
  const play = createRules(content);
  const journal = importedJournal({ scenario, members: ids, assign: Object.fromEntries(ids.map((id, i) => [id, i])) }, members, edition, seed);
  const history = play.replay(journal);
  let n = 0;
  const act = (action: Action, seat = 0) => {
    const command = { id: `t${n++}`, revision: history.length - 1, seat, action };
    history.push(play.apply(history, command)); journal.commands.push(command);
    return history.at(-1)!;
  };
  return { content, rules: play, history, state, act, now: () => history.at(-1)! };
}

/** The first characters a new Gloomhaven Second Edition party offers: one of each of four starting classes. */
export const GH2E_STARTERS: Recruit[] = [
  { name: 'Brin', classId: 'bruiser' }, { name: 'Tessa', classId: 'spellweaver' }, { name: 'Pike', classId: 'silent-knife' }, { name: 'Odo', classId: 'cragheart' },
];
