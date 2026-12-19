// A headless GH2E table for tests (skipped when the private import is absent).
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { CampaignRules } from '../../src/campaign/data';
import { GH2E_STARTERS, importRules, openCampaignTable, recruited as recruitedIn, type Recruit } from '../../tools/lib/campaign-table';

export const GH2E_DIR = join(homedir(), '.cache/libregloom/gh2e');
export const STARTERS = GH2E_STARTERS;
export const hasGh2e = () => existsSync(join(GH2E_DIR, 'manifest.json')) && existsSync(join(GH2E_DIR, 'scenarios/1.json'));
/** True when scenarios 1 and 2 use the authored (book) maps rather than the generated placeholders. */
export const hasAuthoredMaps = () => hasGh2e() && ['1', '2'].every(n => JSON.parse(readFileSync(join(GH2E_DIR, `scenarios/${n}.json`), 'utf8')).layout === 'book');
export const gh2eRules = (): Promise<CampaignRules> => importRules(GH2E_DIR);
export const recruited = (rules: CampaignRules, who: Recruit[]) => recruitedIn(rules, 'gh2e', who);
export const openTable = (scenario: string, who: Recruit[], seed = 1, rules?: CampaignRules) => openCampaignTable(GH2E_DIR, 'gh2e', scenario, who, seed, rules);
export type { Recruit };
