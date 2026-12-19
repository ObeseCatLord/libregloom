// The group's own campaign state between scenarios. It is seeded once from
// the private Digital import and then changed only by logged commands, so
// every edit can be undone through the same history and rollback model as
// the table session. Digital's save is never written.
import type { ImportedCampaign, ImportedParty, PartyMember, QuestStatus } from '../import/digital';
import {
  CHECKS_PER_PERK, MAX_CHECKMARKS, MAX_LEVEL, cardLevel, handProblems, levelUpChoices, maxHp, nextLevelXp, sellPrice,
} from './rules';
import type { CampaignRules } from './data';
import { applyOutpost, newOutpost, outpostActions, RESOURCES, type Enhancement, type Outpost, type OutpostAction } from './outpost';
import { applyProgress, applyRewards, availableQuests, inSupply, lootTreasure, prosperityLevelOf, readCrossedSections, readSection, personalQuest, progressActions, questName, type ProgressAction } from './progress';

export const STATE_FORMAT = 'libregloom-campaign';
export const STATE_VERSION = 1;

export interface Member {
  id: string; name: string; classId: string; level: number; xp: number; gold: number;
  /** Battle-goal checkmarks toward the next perk (0-2). */
  checks: number;
  /** Every battle-goal checkmark the character has earned (up to 18, six perks' worth); absent in older saves, where it is `checks`. */
  checksTotal?: number;
  /** Perks earned but not yet ticked. */
  perkPoints: number;
  /** Ticks per perk ID. */
  perks: Record<string, number>;
  ownedCards: number[];
  hand: number[];
  /** Owned item IDs (an item may be owned twice); `equipped` is a subset by index. */
  items: string[];
  equipped: string[];
  active: boolean;
  retired: boolean;
  notes: string;
  /** Frosthaven: the character's own materials and herbs. */
  resources?: Record<string, number>;
  enhancements?: Enhancement[];
  /** Personal quest card and progress per requirement. */
  personalQuest?: string; pqProgress?: number[];
  /** Battle goal chosen for the next scenario. */
  battleGoal?: string;
  /** Masteries achieved (indices into the class's list). */
  masteries?: number[];
  /** Who plays the character: retired characters give their player's next character perk marks. */
  player?: string;
  /** Donated to the Great Oak this City Phase. */
  donated?: boolean;
  /** Left the campaign without fulfilling the quest (does not count toward the player's perk marks). */
  abandoned?: boolean;
  /** Frosthaven trial card the character is attempting. */
  trial?: number;
}

export interface CampaignState {
  format: typeof STATE_FORMAT; version: number;
  name: string;
  prosperityXp: number; reputation: number; donations: number; partyGold: number;
  scenarios: Record<string, QuestStatus>;
  achievements: { id: string; name: string; type: string }[];
  members: Member[];
  /** Where the state came from, for the sheet header. */
  source: { kind: 'digital-import' | 'file' | 'empty'; campaign: string; importedAt?: string };
  notes: string;
  /** Frosthaven's outpost: calendar, morale, supply, buildings and event decks (GH2E keeps its event decks and inspiration here too). */
  outpost?: Outpost;
  /** GH2E faction reputation (-10 to 12, or 20 once a faction's envelope opens) and imbuement. */
  factions?: Record<string, number>; factionUnlocks?: string[]; imbuement?: number;
  /** Campaign sections read (prosperity, reputation, retirement, ...). */
  sectionsRead?: string[];
  /** Classes unlocked beyond the starting ones; absent in saves from before class unlocks (every class open). */
  unlockedClasses?: string[];
  /** Personal quests added to the deck, and those completed by retirement. */
  unlockedQuests?: string[]; completedQuests?: string[];
  /** Numbered treasures looted, and item designs added to the supply. */
  treasures?: string[]; unlockedItems?: string[];
  /** Frosthaven: pets in the stable, the trial in play and those passed, challenges kept and completed, favors. */
  pets?: string[]; trials?: { next: number; passed: number[] };
  challenges?: { active: number[]; done: number[] }; favors?: Record<string, number>;
}

export type CampaignAction =
  | { type: 'recruit'; name: string; classId: string; gold?: number; player?: string; personalQuest?: string }
  | OutpostAction
  | ProgressAction
  | { type: 'level-up'; member: string; card: number; perk: string | null }
  | { type: 'set-hand'; member: string; cards: number[] }
  | { type: 'tick-perk'; member: string; perk: string }
  | { type: 'untick-perk'; member: string; perk: string }
  | { type: 'gold'; member: string; delta: number; note?: string }
  | { type: 'buy'; member: string; item: string; price?: number }
  | { type: 'sell'; member: string; item: string; price?: number }
  | { type: 'add-item'; member: string; item: string }
  | { type: 'remove-item'; member: string; item: string }
  | { type: 'equip'; member: string; item: string; on: boolean }
  | { type: 'record-scenario'; scenario: string; success: boolean;
    results: Record<string, { xp: number; gold: number; checks: number; resources?: Record<string, number> }>;
    /** Numbered treasures looted at the table, each with its character (and any random draw for it). */
    treasures?: { treasure: string; member: string; scenario?: string; item?: string }[];
    unlock: string[]; prosperity: number; reputation: number;
    /** Also apply the scenario's own rewards from the import (gold, prosperity, items, reputation...); reward items go to itemsTo. */
    applyRewards?: boolean; itemsTo?: string;
    /** Conclusion sections read on a win (a scenario with several endings names the one the table reached). */
    conclusions?: string[] }
  | { type: 'set-scenario'; scenario: string; status: QuestStatus }
  | { type: 'override'; path: string; value: unknown; note?: string }
  | { type: 'rename'; member: string; name: string }
  /** The host's own corrections: any of a character's fields (see GM_FIELDS), the campaign's, a character brought in whole, or several at once (a file import). */
  | { type: 'gm-member'; member: string; fields: GmFields; note?: string }
  | { type: 'gm-campaign'; fields: GmCampaignFields; note?: string }
  | { type: 'add-member'; member: Member }
  | { type: 'gm-batch'; edits: (Extract<CampaignAction, { type: 'gm-member' | 'gm-campaign' | 'add-member' }>)[]; note?: string }
  | { type: 'rollback'; to: number };

/** The fields a host may set on a character, all at once or a few. */
export const GM_FIELDS = ['name', 'level', 'xp', 'gold', 'checks', 'checksTotal', 'perkPoints', 'perks', 'ownedCards', 'hand', 'items', 'equipped', 'notes', 'retired', 'active', 'resources'] as const;
export type GmField = typeof GM_FIELDS[number];
export type GmFields = Partial<Pick<Member, GmField>>;
export const GM_CAMPAIGN_FIELDS = ['name', 'prosperityXp', 'reputation', 'donations', 'partyGold', 'notes', 'scenarios'] as const;
export type GmCampaignField = typeof GM_CAMPAIGN_FIELDS[number];
export type GmCampaignFields = Partial<Pick<CampaignState, GmCampaignField>>;

export interface Revision { state: CampaignState; event: string; parent: number | null }

const memberId = (m: Pick<PartyMember, 'name' | 'classId'>) => `${m.classId.replace(/ID$/, '').toLowerCase()}-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** Seeds campaign state from the Digital import. */
export function seedFromImport(party: ImportedParty, campaign: ImportedCampaign | null, importedAt?: string): CampaignState {
  const selected = new Set(party.members.map(memberId));
  // Party slots first, in Digital's order, then the bench.
  const roster = [...party.members, ...(party.roster ?? []).filter(m => !selected.has(memberId(m)))];
  const members = roster.map((m): Member => {
    const perks: Record<string, number> = {};
    for (const id of m.perks) perks[id] = (perks[id] ?? 0) + 1;
    return {
      id: memberId(m), name: m.name, classId: m.classId, level: m.level, xp: m.xp, gold: m.gold,
      checks: m.perkChecks ?? 0, perkPoints: m.perkPoints ?? 0, perks,
      ownedCards: [...m.ownedCards], hand: [...m.handCards],
      items: [...m.items, ...(m.boundItems ?? [])], equipped: [...m.items],
      active: selected.has(memberId(m)), retired: false, notes: '',
    };
  });
  const scenarios: Record<string, QuestStatus> = {};
  for (const q of campaign?.quests ?? []) if (q.scenario) scenarios[q.scenario] = q.status;
  return {
    format: STATE_FORMAT, version: STATE_VERSION, name: party.campaign,
    prosperityXp: campaign?.prosperityXp ?? party.prosperityXp ?? 0,
    reputation: campaign?.reputation ?? party.reputation ?? 0,
    donations: campaign?.donations ?? 0, partyGold: campaign?.partyGold ?? party.partyGold ?? 0,
    scenarios,
    achievements: (campaign?.achievements ?? []).filter(a => a.achieved && a.type !== 'Trophy').map(({ id, name, type }) => ({ id, name, type })),
    members,
    source: { kind: 'digital-import', campaign: party.campaign, importedAt },
    notes: '',
  };
}

const int = (v: unknown, what: string) => {
  if (!Number.isSafeInteger(v)) throw Error(`${what} must be a whole number.`);
  return v as number;
};

function memberOf(state: CampaignState, id: string) {
  const m = state.members.find(x => x.id === id);
  if (!m) throw Error('Unknown character.');
  return m;
}
const withMember = (state: CampaignState, id: string, change: (m: Member) => Member): CampaignState =>
  ({ ...state, members: state.members.map(m => (m.id === id ? change(m) : m)) });

/** Applies one command and returns the new state with a log line. Throws with a player-facing message when the command breaks a rule. */
export function applyCampaign(state: CampaignState, action: CampaignAction, rules: CampaignRules): { state: CampaignState; event: string } {
  switch (action.type) {
    case 'level-up': {
      const m = memberOf(state, action.member);
      const status = levelUpStatus(state, m, rules);
      if (!status.ok) throw Error(status.reason);
      const next = status.next;
      const byProsperity = status.byProsperity;
      const level = m.level + 1;
      const card = rules.cards.get(action.card);
      if (!card || !levelUpChoices([...rules.cards.values()], m.classId, m.ownedCards, level).some(c => c.id === card.id)) {
        throw Error(`Choose a new ${rules.className(m.classId)} card of level ${level} or lower.`);
      }
      let perks = m.perks;
      let perkPoints = m.perkPoints + 1;
      let perkText = '';
      if (action.perk) {
        perks = tickPerk(m, action.perk, rules);
        perkPoints -= 1;
        perkText = `, perk “${rules.perks.get(action.perk)!.text}”`;
      }
      const hp = maxHp(rules.classes.get(m.classId)!, level);
      return {
        state: withMember(state, m.id, x => ({ ...x, level, ownedCards: [...x.ownedCards, card.id], perks, perkPoints, xp: byProsperity ? next : x.xp })),
        event: `${m.name} reached level ${level} (${hp} HP): added ${card.name}${perkText}.`,
      };
    }
    case 'set-hand': {
      const m = memberOf(state, action.member);
      const cls = rules.classes.get(m.classId);
      if (!Array.isArray(action.cards) || !cls) throw Error('Invalid hand.');
      const cards = action.cards.map(c => int(c, 'Card'));
      const problems = handProblems(cards, m.ownedCards, rules.cards, cls.handSize, m.level);
      if (problems.length) throw Error(problems[0]);
      return { state: withMember(state, m.id, x => ({ ...x, hand: cards })), event: `${m.name} chose a hand of ${cards.length} cards.` };
    }
    case 'tick-perk': {
      const m = memberOf(state, action.member);
      if (m.perkPoints < 1) throw Error(`${m.name} has no perk to spend.`);
      const perks = tickPerk(m, action.perk, rules);
      return {
        state: withMember(state, m.id, x => ({ ...x, perks, perkPoints: x.perkPoints - 1 })),
        event: `${m.name} took perk “${rules.perks.get(action.perk)!.text}”.`,
      };
    }
    case 'untick-perk': {
      const m = memberOf(state, action.member);
      if (!m.perks[action.perk]) throw Error('That perk is not ticked.');
      const perks = { ...m.perks, [action.perk]: m.perks[action.perk] - 1 };
      if (!perks[action.perk]) delete perks[action.perk];
      return {
        state: withMember(state, m.id, x => ({ ...x, perks, perkPoints: x.perkPoints + 1 })),
        event: `${m.name} unticked perk “${rules.perks.get(action.perk)?.text ?? action.perk}” (correction).`,
      };
    }
    case 'gold': {
      const m = memberOf(state, action.member);
      const delta = int(action.delta, 'Gold');
      if (m.gold + delta < 0) throw Error(`${m.name} has only ${m.gold} gold.`);
      return {
        state: withMember(state, m.id, x => ({ ...x, gold: x.gold + delta })),
        event: `${m.name} ${delta >= 0 ? 'gained' : 'spent'} ${Math.abs(delta)} gold${action.note ? ` (${action.note})` : ''}.`,
      };
    }
    case 'buy': case 'sell': case 'add-item': case 'remove-item': {
      const m = memberOf(state, action.member);
      const item = rules.items.get(action.item);
      if (!item) throw Error('Unknown item.');
      // Frosthaven items are crafted from resources, not bought; crafting is not modelled yet.
      if (action.type === 'buy' && rules.outpost && item.cost === 0 && action.price === undefined) throw Error(`${item.name} has no shop price (it is crafted or found). Use Add instead.`);
      if (action.type === 'buy' && (rules.progress || rules.ruleset === 'gh2e') && !inSupply(state, rules, item.id)) throw Error(`${item.name} is not in the shop yet (prosperity or a design unlocks it). Use Add for items found another way.`);
      const adding = action.type === 'buy' || action.type === 'add-item';
      const price = action.type === 'buy' ? int(action.price ?? item.cost, 'Price')
        : action.type === 'sell' ? int(action.price ?? sellPrice(item), 'Price') : 0;
      if (adding) {
        if (m.items.includes(item.id)) throw Error(`${m.name} already owns ${item.name}.`);
        // The box holds `count` copies of an item (GH2E rulebook p. 57): once the characters hold them all the supply has none.
        if (action.type === 'buy' && rules.ruleset === 'gh2e' && state.members.reduce((n, x) => n + x.items.filter(i => i === item.id).length, 0) >= item.count) throw Error(`No copy of ${item.name} is left in the supply.`);
        if (price > m.gold) throw Error(`${item.name} costs ${price} gold; ${m.name} has ${m.gold}.`);
        const verb = action.type === 'buy' ? `bought ${item.name} for ${price} gold` : `added ${item.name}`;
        return { state: withMember(state, m.id, x => ({ ...x, gold: x.gold - price, items: [...x.items, item.id] })), event: `${m.name} ${verb}.` };
      }
      const at = m.items.indexOf(item.id);
      if (at < 0) throw Error(`${m.name} does not own ${item.name}.`);
      const verb = action.type === 'sell' ? `sold ${item.name} for ${price} gold` : `removed ${item.name}`;
      // A sold item returns to the available supply (GH2E rulebook p. 52), even one that came from a treasure or a design.
      const back = action.type === 'sell' && rules.ruleset === 'gh2e' && !(state.unlockedItems ?? []).includes(item.id) ? { unlockedItems: [...(state.unlockedItems ?? []), item.id] } : {};
      return {
        state: { ...withMember(state, m.id, x => ({
          ...x, gold: x.gold + price, items: x.items.filter((_, i) => i !== at), equipped: x.equipped.filter(id => id !== item.id),
        })), ...back },
        event: `${m.name} ${verb}.`,
      };
    }
    case 'equip': {
      const m = memberOf(state, action.member);
      const item = rules.items.get(action.item);
      if (!item || !m.items.includes(item.id)) throw Error('Equip an item the character owns.');
      const equipped = action.on ? [...m.equipped.filter(id => id !== item.id), item.id] : m.equipped.filter(id => id !== item.id);
      return { state: withMember(state, m.id, x => ({ ...x, equipped })), event: `${m.name} ${action.on ? 'equipped' : 'unequipped'} ${item.name}.` };
    }
    case 'record-scenario': {
      const title = rules.scenarioTitle(action.scenario);
      if (!title) throw Error('Unknown scenario.');
      let next = state;
      const lines: string[] = [];
      for (const [id, r] of Object.entries(action.results ?? {})) {
        const m = memberOf(state, id);
        const xp = int(r.xp, 'XP'); const gold = int(r.gold, 'Gold'); const checks = int(r.checks, 'Checkmarks');
        if (xp < 0 || gold < 0 || checks < 0) throw Error('Scenario rewards cannot be negative; use a manual override.');
        // Every three checkmarks give a perk mark, up to six perks (18 checkmarks) from battle goals (GH2E rulebook p. 15, p. 54).
        const before = m.checksTotal ?? m.checks;
        const total = Math.min(MAX_CHECKMARKS, before + checks);
        const res = Object.entries(r.resources ?? {}).filter(([k, v]) => RESOURCES.includes(k) && Number.isSafeInteger(v) && v > 0);
        next = withMember(next, id, x => ({
          ...x, xp: x.xp + xp, gold: x.gold + gold,
          ...(res.length ? { resources: res.reduce((all, [k, v]) => ({ ...all, [k]: (all[k] ?? 0) + v }), { ...(x.resources ?? {}) }) } : {}),
          checks: total % CHECKS_PER_PERK, checksTotal: total, perkPoints: x.perkPoints + Math.floor(total / CHECKS_PER_PERK) - Math.floor(before / CHECKS_PER_PERK),
        }));
        lines.push(`${m.name} +${xp} XP, +${gold} gold${checks ? `, +${checks} ✓` : ''}${res.length ? `, ${res.map(([k, v]) => `${v} ${k}`).join(', ')}` : ''}`);
      }
      const scenarios = { ...next.scenarios };
      if (action.success) scenarios[action.scenario] = 'completed';
      for (const id of action.unlock ?? []) {
        if (!rules.scenarioTitle(id)) throw Error(`Unknown scenario ${id}.`);
        if (scenarios[id] !== 'completed') scenarios[id] = 'available';
      }
      next = {
        ...next, scenarios,
        prosperityXp: next.prosperityXp + int(action.prosperity ?? 0, 'Prosperity'),
        reputation: Math.max(-20, Math.min(20, next.reputation + int(action.reputation ?? 0, 'Reputation'))),
      };
      // Campaign upkeep: the scenario's own rewards, inspiration for a party under four (GH2E and Frosthaven),
      // and the end of this City Phase's battle goals and donations.
      const auto: string[] = [];
      if (action.success && action.applyRewards) {
        const rewards = rules.progress?.scenarioRewards.get(action.scenario)?.rewards;
        if (rewards) { const r = applyRewards(next, rewards, rules, undefined, undefined, action.itemsTo); next = r.state; auto.push(...r.notes); }
      }
      // Treasures are kept win or lose (a lost scenario keeps its experience, gold and treasure).
      for (const t of action.treasures ?? []) { const r = lootTreasure(next, { type: 'treasure', ...t }, rules); next = r.state; auto.push(r.event.replace(/\.$/, '')); }
      if (action.success) for (const id of action.conclusions ?? []) { const r = readSection(next, id, rules); next = r.state; auto.push(...r.notes.map(n => n.replace(/\.$/, ''))); }
      if (action.success && (rules.ruleset === 'gh2e' || rules.ruleset === 'fh')) {
        const bonus = Math.max(0, 4 - Object.keys(action.results ?? {}).length);
        if (bonus) {
          const o = next.outpost ?? newOutpost(rules.outpost);
          next = { ...next, outpost: { ...o, inspiration: o.inspiration + bonus } };
          auto.push(`inspiration +${bonus}`);
        }
      }
      if (next.members.some(m => m.battleGoal || m.donated)) next = { ...next, members: next.members.map(m => ({ ...m, battleGoal: undefined, donated: undefined })) };
      const settled = readCrossedSections(next, rules);
      next = settled.state;
      auto.push(...settled.notes);
      const extra = [
        ...auto,
        action.unlock?.length ? `unlocked ${action.unlock.map(id => rules.scenarioTitle(id)).join(', ')}` : '',
        action.prosperity ? `prosperity ${action.prosperity > 0 ? '+' : ''}${action.prosperity}` : '',
        action.reputation ? `reputation ${action.reputation > 0 ? '+' : ''}${action.reputation}` : '',
      ].filter(Boolean);
      return { state: next, event: `${action.success ? 'Won' : 'Lost'} ${title}: ${[...lines, ...extra].join('; ') || 'no rewards'}.` };
    }
    case 'recruit': {
      // A new level-1 character: owns the class's level-1 and X cards, holds the first hand-size of them.
      const cls = rules.classes.get(action.classId);
      const name = String(action.name ?? '').trim();
      if (!cls) throw Error('Choose a class.');
      if (!name || name.length > 40) throw Error('Give the character a name of up to 40 characters.');
      const owned = [...rules.cards.values()].filter(c => c.classId === cls.id && (c.level === 1 || c.level === '1' || c.level === 'X')).map(c => c.id);
      const ids = new Set(state.members.map(m => m.id));
      let id = `${cls.id}-${name.toLowerCase().replace(/\W+/g, '-')}`;
      for (let n = 2; ids.has(id); n++) id = `${cls.id}-${name.toLowerCase().replace(/\W+/g, '-')}-${n}`;
      const gold = int(action.gold ?? 0, 'Starting gold');
      if (state.unlockedClasses && cls.locked && !state.unlockedClasses.includes(cls.id)) throw Error(`The ${cls.name} class is still locked.`);
      // A player's new character gains one perk mark per character that player has retired (rulebook p. 56).
      const player = action.player?.trim() || undefined;
      const lineage = player ? state.members.filter(m => m.retired && !m.abandoned && m.player === player).length : 0;
      const quest = action.personalQuest ? personalQuest(rules, action.personalQuest) : undefined;
      if (action.personalQuest && (!quest || !availableQuests(state, rules).includes(quest))) throw Error('That personal quest is not in the available deck.');
      const member: Member = {
        id, name, classId: cls.id, level: 1, xp: 0, gold, checks: 0, perkPoints: lineage, perks: {},
        ownedCards: owned, hand: owned.slice(0, cls.handSize), items: [], equipped: [],
        active: state.members.filter(m => m.active && !m.retired).length < 4, retired: false, notes: '',
        ...(player ? { player } : {}), ...(quest ? { personalQuest: quest.cardId, pqProgress: quest.requirements.map(() => 0) } : {}),
      };
      return {
        state: { ...state, members: [...state.members, member] },
        event: `${name} the ${cls.name} joins the campaign${gold ? ` with ${gold} gold` : ''}${lineage ? ` and ${lineage} perk mark${lineage > 1 ? 's' : ''} from ${player}'s retired characters` : ''}${quest ? `, on the personal quest “${questName(rules, quest)}”` : ''}.`,
      };
    }
    case 'rename': {
      const m = memberOf(state, action.member);
      const name = cleanName(action.name);
      if (!name) throw Error('Give the character a name of up to 40 characters.');
      if (name === m.name) return { state, event: '' };
      return { state: withMember(state, m.id, x => ({ ...x, name })), event: `${m.name} is now called ${name}.` };
    }
    case 'gm-member': {
      const m = memberOf(state, action.member);
      const { member, changes } = gmMember(m, action.fields, rules);
      if (!changes.length) return { state, event: '' };
      return { state: withMember(state, m.id, () => member), event: `GM edit on ${member.name}: ${changes.join('; ')}${action.note ? ` (${action.note})` : ''}.` };
    }
    case 'gm-campaign': {
      const { next, changes } = gmCampaign(state, action.fields, rules);
      if (!changes.length) return { state, event: '' };
      return { state: next, event: `GM edit on the campaign: ${changes.join('; ')}${action.note ? ` (${action.note})` : ''}.` };
    }
    case 'add-member': {
      const m = cleanMember(action.member);
      if (state.members.some(x => x.id === m.id)) throw Error(`A character with the id ${m.id} is already here.`);
      const checked = gmMember({ ...m, perks: {}, ownedCards: [], hand: [], items: [], equipped: [] }, { perks: m.perks, ownedCards: m.ownedCards, hand: m.hand, items: m.items, equipped: m.equipped }, rules, true);
      return { state: { ...state, members: [...state.members, { ...checked.member, active: false }] }, event: `${m.name} the ${rules.className(m.classId)} was brought into the campaign (level ${m.level}).` };
    }
    case 'gm-batch': {
      if (!Array.isArray(action.edits) || !action.edits.length || action.edits.length > 200) throw Error('A batch holds between 1 and 200 edits.');
      let next = state;
      const lines: string[] = [];
      for (const edit of action.edits) {
        if (!edit || !['gm-member', 'gm-campaign', 'add-member'].includes(edit.type)) throw Error('That cannot be part of a batch.');
        const r = applyCampaign(next, edit, rules);
        next = r.state;
        if (r.event) lines.push(r.event.replace(/\.$/, ''));
      }
      return { state: next, event: `${lines.length} change${lines.length === 1 ? '' : 's'} applied${action.note ? ` (${action.note})` : ''}:\n${lines.map(l => `· ${l}`).join('\n')}` };
    }
    case 'set-scenario': {
      const title = rules.scenarioTitle(action.scenario);
      if (!title || !['locked', 'available', 'completed'].includes(action.status)) throw Error('Unknown scenario or status.');
      return { state: { ...state, scenarios: { ...state.scenarios, [action.scenario]: action.status } }, event: `Marked ${title} ${action.status}.` };
    }
    case 'override': {
      const next = setPath(state, action.path, action.value);
      const problem = validateState(next);
      if (problem) throw Error(`Override rejected: ${problem}`);
      return { state: next, event: `Manual override: ${action.path} = ${JSON.stringify(action.value)}${action.note ? ` (${action.note})` : ''}.` };
    }
    default:
      if (outpostActions.includes((action as { type: string }).type)) return applyOutpost(state, action as OutpostAction, rules);
      if (progressActions.includes((action as { type: string }).type)) return applyProgress(state, action as ProgressAction, rules);
      throw Error('Unknown campaign action.');
  }
}

/**
 * Whether a character may level up now, and how. Levelling up happens in the City Phase, which the camp stands for
 * (GH2E rulebook p. 53, p. 54): the experience total must reach the next level's requirement; the total does not reset.
 * GH2E and Frosthaven also let a character below half the prosperity level (rounded up) level without the experience,
 * then set the experience to the new level's requirement (p. 53).
 */
export function levelUpStatus(state: CampaignState, m: Member, rules: CampaignRules):
  { ok: true; next: number; byProsperity: boolean } | { ok: false; reason: string; next: number | null } {
  const next = nextLevelXp(m.level);
  if (m.level >= MAX_LEVEL || next === null) return { ok: false, reason: `${m.name} is already level ${MAX_LEVEL}.`, next: null };
  const byProsperity = m.xp < next && (rules.ruleset === 'gh2e' || rules.ruleset === 'fh') && m.level < Math.ceil(prosperityLevelOf(state, rules.ruleset) / 2);
  if (m.xp < next && !byProsperity) return { ok: false, reason: `${m.name} needs ${next} XP to reach level ${m.level + 1}.`, next };
  return { ok: true, next, byProsperity };
}

function tickPerk(m: Member, perkId: string, rules: CampaignRules) {
  const perk = rules.perks.get(perkId);
  if (!perk || perk.classId !== m.classId) throw Error(`That perk is not on the ${rules.className(m.classId)} sheet.`);
  const ticks = m.perks[perk.id] ?? 0;
  if (ticks >= perk.available) throw Error(`“${perk.text}” has no box left.`);
  const perks = { ...m.perks, [perk.id]: ticks + 1 };
  const deck = rules.deckFor(m.classId, perks);
  if (deck.problems.length) throw Error(`Locked perk: ${deck.problems[0]}`);
  return perks;
}

const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const nonNeg = (v: unknown, what: string, max = Number.MAX_SAFE_INTEGER) => {
  if (!Number.isSafeInteger(v) || (v as number) < 0 || (v as number) > max) throw Error(`${what} must be a whole number from 0 to ${max === Number.MAX_SAFE_INTEGER ? 'a large number' : max}.`);
  return v as number;
};
const ids = (v: unknown, what: string) => {
  if (!Array.isArray(v) || v.some(x => typeof x !== 'string' || !x || x.length > 80)) throw Error(`${what} must be a list of ids.`);
  return v as string[];
};

/**
 * Applies a host's corrections to one character and says what changed. Each field is checked against the class and
 * the box (a card of the class, a perk on its sheet with a box left, an item that exists) and nothing else: levels, XP and
 * gold may disagree with each other, because the host is correcting a table that did.
 */
function gmMember(m: Member, fields: GmFields, rules: CampaignRules, fresh = false): { member: Member; changes: string[] } {
  if (!fields || typeof fields !== 'object') throw Error('Nothing to change.');
  const out: Member = { ...m };
  const changes: string[] = [];
  const note = (label: string, from: unknown, to: unknown) => changes.push(`${label} ${typeof from === 'object' ? '' : `${String(from)} → `}${typeof to === 'object' ? 'changed' : String(to)}`.replace(/\s+/g, ' '));
  for (const key of Object.keys(fields)) if (!(GM_FIELDS as readonly string[]).includes(key)) throw Error(`${key} is not a field a GM can set.`);
  const cls = rules.classes.get(m.classId);
  if ('name' in fields) { const name = cleanName(fields.name); if (!name) throw Error('Give the character a name of up to 40 characters.'); if (name !== m.name) note('name', m.name, name); out.name = name; }
  if ('level' in fields) { const v = fields.level; if (!Number.isSafeInteger(v) || (v as number) < 1 || (v as number) > MAX_LEVEL) throw Error(`Level must be 1 to ${MAX_LEVEL}.`); if (v !== m.level) note('level', m.level, v); out.level = v as number; }
  if ('xp' in fields) { const v = nonNeg(fields.xp, 'Experience'); if (v !== m.xp) note('XP', m.xp, v); out.xp = v; }
  if ('gold' in fields) { const v = nonNeg(fields.gold, 'Gold'); if (v !== m.gold) note('gold', m.gold, v); out.gold = v; }
  if ('checks' in fields) { const v = nonNeg(fields.checks, 'Checkmarks toward a perk', CHECKS_PER_PERK - 1); if (v !== m.checks) note('checkmarks', m.checks, v); out.checks = v; }
  if ('checksTotal' in fields) { const v = nonNeg(fields.checksTotal, 'Checkmarks', MAX_CHECKMARKS); if (v !== (m.checksTotal ?? m.checks)) note('total checkmarks', m.checksTotal ?? m.checks, v); out.checksTotal = v; }
  if ('perkPoints' in fields) { const v = nonNeg(fields.perkPoints, 'Perk marks to spend', 99); if (v !== m.perkPoints) note('perk marks to spend', m.perkPoints, v); out.perkPoints = v; }
  if ('notes' in fields) { if (typeof fields.notes !== 'string' || fields.notes.length > 4000) throw Error('Notes are text of up to 4000 characters.'); if (fields.notes !== m.notes) note('notes', '', 'changed'); out.notes = fields.notes; }
  for (const key of ['retired', 'active'] as const) if (key in fields) { if (typeof fields[key] !== 'boolean') throw Error(`${key} is yes or no.`); if (fields[key] !== m[key]) note(key, m[key], fields[key]); out[key] = fields[key] as boolean; }
  if ('resources' in fields) {
    const r = fields.resources;
    if (r !== undefined && (!r || typeof r !== 'object' || Object.entries(r).some(([k, v]) => !RESOURCES.includes(k) || !Number.isSafeInteger(v) || v < 0))) throw Error('Resources are counts of the known materials and herbs.');
    if (!same(r, m.resources)) note('resources', '', 'changed');
    if (r === undefined) delete out.resources; else out.resources = { ...r };
  }
  if ('perks' in fields) {
    const p = fields.perks;
    if (!p || typeof p !== 'object') throw Error('Perks are a count per perk.');
    const next: Record<string, number> = {};
    for (const [id, n] of Object.entries(p)) {
      const count = nonNeg(n, 'A perk count', 9);
      if (!count) continue;
      const perk = rules.perks.get(id);
      if (!perk) { if (m.perks[id] === count) { next[id] = count; continue; } throw Error(`${id} is not a perk this box knows.`); }
      if (perk.classId !== m.classId) throw Error(`“${perk.text}” is not on the ${rules.className(m.classId)} sheet.`);
      if (count > perk.available) throw Error(`“${perk.text}” has only ${perk.available} box${perk.available === 1 ? '' : 'es'}.`);
      next[id] = count;
    }
    if (cls) { const deck = rules.deckFor(m.classId, next); if (deck.problems.length) throw Error(`Those perks do not fit together: ${deck.problems[0]}`); }
    if (!same(next, m.perks)) note('perks', Object.values(m.perks).reduce((a, b) => a + b, 0) + ' ticked', Object.values(next).reduce((a, b) => a + b, 0) + ' ticked');
    out.perks = next;
  }
  if ('ownedCards' in fields) {
    const raw = fields.ownedCards;
    if (!Array.isArray(raw)) throw Error('Owned cards are a list of card ids.');
    const owned = raw.map(c => { if (!Number.isSafeInteger(c)) throw Error('A card id is a number.'); return c as number; });
    if (new Set(owned).size !== owned.length) throw Error('A card is listed twice.');
    for (const id of owned) { const c = rules.cards.get(id); if (!c) throw Error(`Card ${id} is not in this box.`); if (c.classId !== m.classId) throw Error(`${c.name} is not a ${rules.className(m.classId)} card.`); }
    if (!same(owned, m.ownedCards)) note('cards owned', m.ownedCards.length, owned.length);
    out.ownedCards = owned;
  }
  if ('hand' in fields || 'ownedCards' in fields) {
    const raw = 'hand' in fields ? fields.hand : out.hand;
    if (!Array.isArray(raw)) throw Error('A hand is a list of card ids.');
    let hand = raw.map(c => { if (!Number.isSafeInteger(c)) throw Error('A card id is a number.'); return c as number; });
    // Cards the character no longer owns leave the hand; a hand the host names must be made of owned cards.
    if ('hand' in fields && hand.some(c => !out.ownedCards.includes(c))) throw Error('The hand holds a card the character does not own.');
    hand = hand.filter(c => out.ownedCards.includes(c));
    if (new Set(hand).size !== hand.length) throw Error('A card is in the hand twice.');
    if (cls && hand.length > cls.handSize) throw Error(`A hand holds at most ${cls.handSize} cards.`);
    if (!same(hand, m.hand)) note('hand', m.hand.length, hand.length);
    out.hand = hand;
  }
  if ('items' in fields || 'equipped' in fields) {
    const items = 'items' in fields ? ids(fields.items, 'Items') : out.items;
    for (const id of items) if (!rules.items.has(id) && !m.items.includes(id)) throw Error(`${id} is not an item in this box.`);
    const equipped = ('equipped' in fields ? ids(fields.equipped, 'Equipped items') : out.equipped).filter(id => items.includes(id));
    if (new Set(equipped).size !== equipped.length) throw Error('An item is equipped twice.');
    if ('equipped' in fields && ids(fields.equipped, 'Equipped items').some(id => !items.includes(id))) throw Error('Equip only items the character owns.');
    if (!same(items, m.items)) note('items', m.items.length, items.length);
    if (!same(equipped, m.equipped)) note('equipped', m.equipped.length, equipped.length);
    out.items = [...items]; out.equipped = equipped;
  }
  void fresh;
  return { member: out, changes };
}

function gmCampaign(state: CampaignState, fields: GmCampaignFields, rules: CampaignRules): { next: CampaignState; changes: string[] } {
  if (!fields || typeof fields !== 'object') throw Error('Nothing to change.');
  for (const key of Object.keys(fields)) if (!(GM_CAMPAIGN_FIELDS as readonly string[]).includes(key)) throw Error(`${key} is not a campaign field a GM can set.`);
  const next: CampaignState = { ...state };
  const changes: string[] = [];
  if ('name' in fields) { const n = typeof fields.name === 'string' ? fields.name.replace(/\s+/g, ' ').trim().slice(0, 60) : ''; if (!n) throw Error('Give the campaign a name.'); if (n !== state.name) changes.push(`name ${state.name} → ${n}`); next.name = n; }
  for (const k of ['prosperityXp', 'donations', 'partyGold'] as const) if (k in fields) { const v = nonNeg(fields[k], k); if (v !== state[k]) changes.push(`${k} ${state[k]} → ${v}`); next[k] = v; }
  if ('reputation' in fields) { const v = fields.reputation; if (!Number.isSafeInteger(v) || (v as number) < -20 || (v as number) > 20) throw Error('Reputation is -20 to 20.'); if (v !== state.reputation) changes.push(`reputation ${state.reputation} → ${v}`); next.reputation = v as number; }
  if ('notes' in fields) { if (typeof fields.notes !== 'string' || fields.notes.length > 8000) throw Error('Notes are text of up to 8000 characters.'); if (fields.notes !== state.notes) changes.push('notes changed'); next.notes = fields.notes; }
  if ('scenarios' in fields) {
    const sc = fields.scenarios;
    if (!sc || typeof sc !== 'object') throw Error('Scenarios are a status per scenario.');
    for (const [id, status] of Object.entries(sc)) { if (!rules.scenarioTitle(id)) throw Error(`Unknown scenario ${id}.`); if (!['locked', 'available', 'completed'].includes(status)) throw Error(`${id}: a scenario is locked, available or completed.`); }
    if (!same(sc, state.scenarios)) changes.push('scenarios changed');
    next.scenarios = { ...sc };
  }
  return { next, changes };
}

/** A character read from a file: only the fields a character has, each of the right kind. Throws a message for the first that is not. */
export function cleanMember(raw: unknown): Member {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') throw Error('A character is an object.');
  const str = (k: string) => { const v = r[k]; if (typeof v !== 'string' || !v) throw Error(`${k} is missing.`); return v; };
  const int = (k: string, min = 0, max = Number.MAX_SAFE_INTEGER) => { const v = r[k]; if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) throw Error(`${k} must be a whole number${min ? ` from ${min}` : ''}.`); return v as number; };
  const list = (k: string) => { const v = r[k]; if (!Array.isArray(v)) throw Error(`${k} must be a list.`); return v as unknown[]; };
  const perks: Record<string, number> = {};
  if (!r.perks || typeof r.perks !== 'object' || Array.isArray(r.perks)) throw Error('perks must be a map.');
  for (const [k, v] of Object.entries(r.perks as Record<string, unknown>)) { if (!Number.isSafeInteger(v) || (v as number) < 0) throw Error('A perk count must be a whole number.'); perks[k] = v as number; }
  const owned = list('ownedCards'); const hand = list('hand'); const items = list('items'); const equipped = list('equipped');
  if (owned.some(x => !Number.isSafeInteger(x)) || hand.some(x => !Number.isSafeInteger(x))) throw Error('Cards are listed by number.');
  if (items.some(x => typeof x !== 'string') || equipped.some(x => typeof x !== 'string')) throw Error('Items are listed by id.');
  const m: Member = {
    id: str('id').slice(0, 80), name: cleanName(str('name')), classId: str('classId'), level: int('level', 1, MAX_LEVEL), xp: int('xp'), gold: int('gold'),
    checks: int('checks', 0, CHECKS_PER_PERK - 1), perkPoints: int('perkPoints'), perks,
    ownedCards: owned as number[], hand: hand as number[], items: items as string[], equipped: equipped as string[],
    active: Boolean(r.active), retired: Boolean(r.retired), notes: typeof r.notes === 'string' ? r.notes.slice(0, 4000) : '',
  };
  if (!m.name) throw Error('name is missing.');
  if (r.checksTotal !== undefined) m.checksTotal = int('checksTotal', 0, MAX_CHECKMARKS);
  if (r.player !== undefined && typeof r.player === 'string') m.player = r.player.slice(0, 24);
  if (r.resources && typeof r.resources === 'object') m.resources = Object.fromEntries(Object.entries(r.resources as Record<string, unknown>).filter(([k, v]) => RESOURCES.includes(k) && Number.isSafeInteger(v) && (v as number) >= 0)) as Record<string, number>;
  return m;
}

/** JSON-pointer-ish path ("members/0/gold") set on a deep copy. */
export function setPath<V>(root: V, path: string, value: unknown): V {
  const parts = path.split('/').filter(Boolean);
  if (!parts.length) throw Error('Override needs a path.');
  const copy = structuredClone(root) as Record<string, unknown>;
  let node: Record<string, unknown> = copy;
  for (const part of parts.slice(0, -1)) {
    const child = node[part];
    if (!child || typeof child !== 'object') throw Error(`No field at ${path}.`);
    node = child as Record<string, unknown>;
  }
  const last = parts[parts.length - 1];
  if (!(last in node) && !Array.isArray(node) && typeof node !== 'object') throw Error(`No field at ${path}.`);
  if (value === undefined) delete node[last]; else node[last] = value;
  return copy as V;
}

/** Shape check for imported files and overrides. Returns a problem or null. */
export function validateState(s: unknown): string | null {
  const st = s as CampaignState;
  if (!st || typeof st !== 'object' || st.format !== STATE_FORMAT) return 'not a Libregloom campaign file';
  if (!Number.isSafeInteger(st.version) || st.version > STATE_VERSION) return 'made by a newer Libregloom';
  for (const k of ['prosperityXp', 'reputation', 'donations', 'partyGold'] as const) if (!Number.isSafeInteger(st[k])) return `${k} must be a whole number`;
  if (typeof st.scenarios !== 'object' || !st.scenarios) return 'scenarios missing';
  if (!Array.isArray(st.members)) return 'members missing';
  const ids = new Set<string>();
  for (const m of st.members) {
    if (!m || typeof m.id !== 'string' || ids.has(m.id)) return 'member IDs must be unique';
    ids.add(m.id);
    for (const k of ['level', 'xp', 'gold', 'checks', 'perkPoints'] as const) if (!Number.isSafeInteger(m[k]) || m[k] < 0) return `${m.name}: ${k} must be a whole number ≥ 0`;
    if (m.level < 1 || m.level > MAX_LEVEL) return `${m.name}: level must be 1-${MAX_LEVEL}`;
    for (const k of ['ownedCards', 'hand', 'items', 'equipped'] as const) if (!Array.isArray(m[k])) return `${m.name}: ${k} must be a list`;
    if (!m.perks || typeof m.perks !== 'object') return `${m.name}: perks must be a map`;
  }
  return null;
}

// ---- history ---------------------------------------------------------------

/** One stored command, as in the table session: revision is the history length the author saw. */
export type CampaignCommand = { id: string; revision: number; seat: number; action: CampaignAction };
export type CampaignJournal = { base: CampaignState; commands: CampaignCommand[] };

/** Appends a command to the history, following session.ts: rollback restores an earlier revision as a new one. */
export function step(history: readonly Revision[], command: CampaignCommand, rules: CampaignRules): Revision {
  const revision = history.length - 1;
  const { action } = command;
  if (command.revision !== revision) throw Error('The campaign changed. Try again.');
  if (action.type === 'rollback') {
    const prior = history[action.to];
    if (!Number.isSafeInteger(action.to) || !prior || action.to >= revision) throw Error('Choose an earlier point in the log.');
    return { state: prior.state, parent: action.to, event: `Restored revision ${action.to}.` };
  }
  const { state, event } = applyCampaign(history[revision].state, action, rules);
  return { state, event, parent: revision };
}

export function replayCampaign(journal: CampaignJournal, rules: CampaignRules): Revision[] {
  const history: Revision[] = [{ state: journal.base, event: `Seeded from ${journal.base.source.kind === 'digital-import' ? 'the Digital import' : 'a file'} (${journal.base.name}).`, parent: null }];
  for (const command of journal.commands) history.push(step(history, command, rules));
  return history;
}

/** Revisions on the current branch, for greying out rolled-back entries. */
export function activeRevisions(history: readonly Revision[]) {
  const active = new Set<number>();
  for (let i: number | null = history.length - 1; i !== null && i >= 0; i = history[i].parent) active.add(i);
  return active;
}

/** Cards a member could put in a hand right now. */
export const playableCards = (m: Member, rules: CampaignRules) =>
  m.ownedCards.map(id => rules.cards.get(id)).filter((c): c is NonNullable<typeof c> => !!c && cardLevel(c) <= m.level);
