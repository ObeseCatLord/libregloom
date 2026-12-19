// New campaigns from camp: an empty party for a box, its first scenario open, and the few rules that apply when the
// first characters are made. Kept apart from the camp's host and screens so a new box is one entry in NEW_CAMPAIGNS.
// No DOM, no private data: the classes, cards and scenarios come from the edition's import.
import type { CampaignRules } from '../campaign/data';
import { startingGold, tracksClasses } from '../campaign/progress';
import { step, type CampaignAction, type CampaignState, type Revision } from '../campaign/state';
import type { RecordScenario } from './result';

export interface NewCampaignKind {
  edition: string; label: string;
  /** The scenario a new campaign opens with. */
  first: string;
  /** The classes a new character can be (the box's starting classes). */
  startingClasses: string[];
  /** What the table tells the first characters about their first shop visit. */
  shopNote: string;
}
export const NEW_CAMPAIGNS: NewCampaignKind[] = [
  {
    edition: 'gh2e', label: 'Gloomhaven Second Edition', first: '1',
    startingClasses: ['bruiser', 'tinkerer', 'spellweaver', 'silent-knife', 'cragheart', 'mindthief'],
    shopNote: 'Each new character starts with 25 gold. The first shop visit may buy any item numbered 001 to 013, which have no reputation requirement.',
  },
];
/** The kinds are keyed by edition id; the ruleset id of the box is the same word for each so far. */
export const newCampaignKind = (edition: string | undefined) => NEW_CAMPAIGNS.find(k => k.edition === edition);

/** An empty party for a box: no characters, the starting classes open, and only its first scenario available. */
export function newCampaignState(rules: CampaignRules, kind: NewCampaignKind, name = 'New campaign'): CampaignState {
  if (!rules.scenarios.has(kind.first)) throw Error(`The import has no scenario ${kind.first}. Re-run the import.`);
  return {
    format: 'libregloom-campaign', version: 1, name, prosperityXp: 0, reputation: 0, donations: 0, partyGold: 0,
    scenarios: { [kind.first]: 'available' },
    achievements: [], members: [], source: { kind: 'empty', campaign: name }, notes: '',
    ...(tracksClasses(rules) ? { unlockedClasses: [] } : {}),
  };
}

/** A new campaign's characters start with the rulebook's starting gold, whatever the form sent. */
export function recruitDefaults(state: CampaignState, rules: CampaignRules, action: CampaignAction, kind = newCampaignKind(rules.ruleset)): CampaignAction {
  if (action.type !== 'recruit') return action;
  if (kind && !kind.startingClasses.includes(action.classId)) throw Error('A new campaign starts with the box’s six starting classes. Other classes unlock through the story.');
  return { ...action, gold: startingGold(state, rules.ruleset) };
}

/** A won scenario opens what the book says it opens (the import's `unlocks`), as long as those scenarios exist. */
export function withUnlocks(record: RecordScenario, rules: CampaignRules): RecordScenario {
  if (!record.success) return record;
  const unlocks = (rules.progress?.scenarioRewards.get(record.scenario)?.unlocks ?? []).filter(id => rules.scenarioTitle(id));
  return unlocks.length ? { ...record, unlock: [...new Set([...record.unlock, ...unlocks])] } : record;
}

export interface Recruit { name: string; classId: string }

/** A new campaign of the edition with these characters recruited the way the camp does it. */
export function recruitParty(rules: CampaignRules, kind: NewCampaignKind, who: Recruit[]): { state: CampaignState; history: Revision[] } {
  let history: Revision[] = [{ state: newCampaignState(rules, kind), event: 'start', parent: null }];
  who.forEach((r, i) => {
    const action = recruitDefaults(history.at(-1)!.state, rules, { type: 'recruit', name: r.name, classId: r.classId, gold: 0, player: `P${i + 1}` } as CampaignAction, kind);
    history = [...history, step(history, { id: `r${i}`, seat: i, revision: history.length - 1, action }, rules)];
  });
  return { state: history.at(-1)!.state, history };
}
