// A headless GH2E table for tests and the sim: the private import (skipped when absent), a new campaign made the way
// the camp makes one, characters recruited by class, and a table opened on a scenario with them seated.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildRules, fetchImport, type CampaignRules } from '../../src/campaign/data';
import { step, type CampaignAction, type CampaignState, type Revision } from '../../src/campaign/state';
import { newCampaignKind, newCampaignState, recruitDefaults } from '../../src/camp/new-campaign';
import { importedJournal, seatMembers } from '../../src/camp/table';
import { loadContent, type Content } from '../../src/play/content';
import { createRules, type Action, type PlayState, type Rules } from '../../src/play/rules';
import { nodeFetch } from '../../tools/lib/node-fetch';

export const GH2E_DIR = join(homedir(), '.cache/libregloom/gh2e');
export const hasGh2e = () => existsSync(join(GH2E_DIR, 'manifest.json')) && existsSync(join(GH2E_DIR, 'scenarios/1.json'));
/** True when scenarios 1 and 2 use the authored (book) maps rather than the generated placeholders. */
export const hasAuthoredMaps = () => hasGh2e() && ['1', '2'].every(n => JSON.parse(readFileSync(join(GH2E_DIR, `scenarios/${n}.json`), 'utf8')).layout === 'book');

/** Campaign rules from the import directory, through the page's own loader with `fetch` pointed at the files. */
export async function gh2eRules(): Promise<CampaignRules> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    try { return new Response(readFileSync(join(GH2E_DIR, String(url).replace(/^\/private\/gh2e\//, ''))), { status: 200 }); } catch { return new Response('', { status: 404 }); }
  }) as typeof fetch;
  try { return buildRules(await fetchImport('/private/gh2e/')); } finally { globalThis.fetch = real; }
}

export interface Recruit { name: string; classId: string }
export const STARTERS: Recruit[] = [
  { name: 'Brin', classId: 'bruiser' }, { name: 'Tessa', classId: 'spellweaver' }, { name: 'Pike', classId: 'silent-knife' }, { name: 'Odo', classId: 'cragheart' },
];

/** A new GH2E campaign with these characters recruited the way the camp does it. */
export function recruited(rules: CampaignRules, who: Recruit[]): { state: CampaignState; history: Revision[] } {
  const kind = newCampaignKind('gh2e')!;
  let history: Revision[] = [{ state: newCampaignState(rules, kind), event: 'start', parent: null }];
  who.forEach((r, i) => {
    const action = recruitDefaults(history.at(-1)!.state, rules, { type: 'recruit', name: r.name, classId: r.classId, gold: 0, player: `P${i + 1}` } as CampaignAction);
    history = [...history, step(history, { id: `r${i}`, seat: i, revision: history.length - 1, action }, rules)];
  });
  return { state: history.at(-1)!.state, history };
}

/** A table on a scenario with the campaign's characters seated (hero i is who[i]); monsters run on their own. */
export async function openTable(scenario: string, who: Recruit[], seed = 1, rules?: CampaignRules): Promise<{ content: Content; rules: Rules; history: PlayState[]; state: CampaignState; act(action: Action, seat?: number): PlayState; now(): PlayState }> {
  const campaign = rules ?? await gh2eRules();
  const { state } = recruited(campaign, who);
  const ids = state.members.map(m => m.id);
  const members = seatMembers(state, campaign, ids);
  const content = await loadContent(nodeFetch(GH2E_DIR), scenario);
  const play = createRules(content);
  const plan = { scenario, members: ids, assign: Object.fromEntries(ids.map((id, i) => [id, i])) };
  const journal = importedJournal(plan, members, 'gh2e', seed);
  const history = play.replay(journal);
  let n = 0;
  const act = (action: Action, seat = 0) => {
    const command = { id: `t${n++}`, revision: history.length - 1, seat, action };
    history.push(play.apply(history, command)); journal.commands.push(command);
    return history.at(-1)!;
  };
  return { content, rules: play, history, state, act, now: () => history.at(-1)! };
}
