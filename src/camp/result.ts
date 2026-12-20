// What a finished table hands back to the camp: a line for the banner and the campaign command that records it.
// No DOM; the host glue feeds it the table's final view.
import { successXp } from '../campaign/rules';
import type { CampaignRules } from '../campaign/data';
import { treasureText } from '../campaign/progress';
import type { CampaignAction } from '../campaign/state';
import type { CampResult } from './state';

/** A finished table as the host's view of it shows it. */
export interface TableOutcome {
  scenario: string; title: string; success: boolean; level: number;
  heroes: { name: string; xp: number; coins: number; resources?: Record<string, number> | null; treasures: string[] }[];
}
export type RecordScenario = Extract<CampaignAction, { type: 'record-scenario' }>;

/**
 * `members[i]` is the character that played hero i (the camp's table order). Heroes with no character (a bundled
 * encounter brings its own) leave nothing behind. XP includes the success bonus; gold is what the hero looted.
 * Battle-goal checkmarks are not tracked at the table yet, so none are recorded.
 */
export function outcomeResult(out: TableOutcome, members: string[], names: Record<string, string> = {}, rules?: CampaignRules): { result: CampResult; record: RecordScenario } {
  const rows: CampResult['members'] = [];
  const results: RecordScenario['results'] = {};
  const treasures: NonNullable<RecordScenario['treasures']> = [];
  const treasureRewards: NonNullable<CampResult['treasureRewards']> = {};
  out.heroes.forEach((hero, i) => {
    const id = members[i];
    if (!id) return;
    const xp = hero.xp + (out.success ? successXp(out.level) : 0);
    const res = Object.fromEntries(Object.entries(hero.resources ?? {}).filter(([, v]) => Number.isSafeInteger(v) && v > 0));
    results[id] = { xp, gold: hero.coins, checks: 0, ...(Object.keys(res).length ? { resources: res } : {}) };
    for (const t of hero.treasures) if (/^\d+$/.test(t)) {
      // A table can have a numbered goal or an unnumbered/foreign chest.  Only a number in this campaign's
      // imported treasure index can become a campaign command; an unknown chest remains visible in the result.
      const reward = rules ? treasureText(rules, t) : '';
      if (!rules || reward) treasures.push({ treasure: t, member: id });
      if (reward) treasureRewards[t] = reward;
    }
    rows.push({ id, name: names[id] ?? hero.name, xp, gold: hero.coins, treasures: hero.treasures, ...(Object.keys(res).length ? { resources: res } : {}) });
  });
  return {
    result: { scenario: out.scenario, title: out.title, success: out.success, level: out.level, ...(Object.keys(treasureRewards).length ? { treasureRewards } : {}), members: rows },
    record: { type: 'record-scenario', scenario: out.scenario, success: out.success, results, treasures, unlock: [], prosperity: 0, reputation: 0, applyRewards: out.success },
  };
}

/** The part of a table view the result needs (a PlayView has it). */
export interface ViewLike {
  result: 'won' | 'lost' | null; title: string; level: number;
  heroes: { name: string; xp: number; coins: number; resources?: Record<string, number> | null; treasures: string[] }[];
}
/** The outcome of a table whose view says it is over; null while it is being played. The camp names the scenario. */
export function outcomeOf(v: ViewLike): Omit<TableOutcome, 'scenario'> | null {
  if (!v.result) return null;
  return { title: v.title, success: v.result === 'won', level: v.level, heroes: v.heroes.map(h => ({ name: h.name, xp: h.xp, coins: h.coins, resources: h.resources ?? null, treasures: h.treasures ?? [] })) };
}
