// The camp as a seat sees it: the party from the campaign state with its card text, perks and items resolved against
// the host's import, plus the session. The host builds it and sends it over the wire, so a guest needs no import of
// its own to look at a character. No DOM.
import { treasureText, factionMax } from '../campaign/progress';
import type { CampaignRules } from '../campaign/data';
import { MAX_CHECKMARKS, cardLevel, equipProblems, levelUpChoices, maxHp, nextLevelXp, sellPrice, smallItemSlots } from '../campaign/rules';
import { levelUpStatus, type CampaignState, type Member } from '../campaign/state';
import { cardFace, type CardFace } from '../play/text';
import { shopView, type ShopView } from './shop';
import type { CampSession } from './state';

export interface CardLine { id: number; name: string; level: number | string; initiative: number; top: string[]; bottom: string[]; inHand: boolean;
  /** The card as the table draws it. */
  face: CardFace }
/** `add` and `remove` are the modifier labels the perk puts in and takes out of the deck, one per card. */
export interface PerkLine { id: string; text: string; available: number; ticked: number; add: string[]; remove: string[] }
/** `sell` is what the shop pays for it: half the printed cost, rounded down. */
export interface ItemLine { id: string; name: string; slot: string; rows: string[]; equipped: boolean; known: boolean; count: number; cost: number; sell: number }
/** What levelling up would do for a character, and what is in the way. `choices` are the cards that may be added (only when it may happen now). */
export interface LevelUpView { ok: boolean; reason: string; newLevel: number; newHp: number; byProsperity: boolean; choices: CardLine[] }
export interface MemberView {
  id: string; name: string; classId: string; className: string; level: number; xp: number; nextXp: number | null; gold: number; maxHp: number;
  retired: boolean; checks: number;
  /** Every battle-goal checkmark earned, of `maxChecks` (6 perks' worth). Three make a perk mark (GH2E rulebook p. 54). */
  checksTotal: number; maxChecks: number;
  perkPoints: number; handSize: number; handCount: number;
  /** Every card the character owns (the pool below shows those at or under its level). */
  ownedIds: number[];
  /** Null at the top level. */
  levelUp: LevelUpView | null;
  /** The hand's card ids in the order the player keeps them. */
  hand: number[];
  cards: CardLine[]; perks: PerkLine[]; deck: { label: string; count: number }[]; deckProblems: string[];
  items: ItemLine[]; itemProblems: string[]; smallSlots: number; problems: string[];
  /** The class is known to the import; false shows ids only. */
  known: boolean;
}
export interface ScenarioLine { id: string; title: string; status: string }
/** What only the host needs for its corrections: every card of each class (owned or not), every item of the box, every scenario, each character's notes. */
export interface GmView {
  cards: Record<string, { id: number; name: string; level: number | string; initiative: number }[]>;
  items: { id: string; name: string; slot: string; cost: number }[];
  scenarios: ScenarioLine[];
  notes: Record<string, string>;
  campaign: { name: string; prosperityXp: number; reputation: number; donations: number; partyGold: number; notes: string };
}
export interface CampView {
  /** Bumped on every change to the session or the party, so a seat can tell a stale view. */
  revision: number;
  campaign: string; ruleset: string; edition: string;
  /** The rulebook gold a recruit starts with in this camp. */
  startingGold: number;
  factions: { name: string; value: number; max: number }[];
  treasureHistory: string[];
  session: CampSession;
  members: MemberView[];
  /** The classes a new character can be, for the recruit card. */
  classes: { id: string; name: string; handSize: number }[];
  scenarios: ScenarioLine[];
  /** What this import cannot give the camp, said plainly. */
  limits: string[];
  /** The shop's stock at the campaign's prosperity, or null where the box has no shop yet. */
  shop: ShopView | null;
  /** The host's address for the next scenario list: a hook for a flowchart later. */
  flowchart: boolean;
  /** Only in the host's copy. */
  gm?: GmView;
}

const plain = (row: string) => row.replace(/\s+/g, ' ').trim();

export function memberView(m: Member, rules: CampaignRules, state?: CampaignState): MemberView {
  const cls = rules.classes.get(m.classId);
  const deck = rules.deckFor(m.classId, m.perks);
  const level = m.level;
  const pool = m.ownedCards.map(id => rules.cards.get(id)).filter((c): c is NonNullable<typeof c> => !!c && cardLevel(c) <= level);
  const handIds = new Set(m.hand);
  const owned = new Map<string, number>();
  for (const id of m.items) owned.set(id, (owned.get(id) ?? 0) + 1);
  const items: ItemLine[] = [...owned.keys()].map(id => {
    const it = rules.items.get(id);
    return { id, name: it?.name ?? id, slot: it?.slot ?? '?', rows: (it?.rows ?? []).map(plain), equipped: m.equipped.includes(id), known: Boolean(it), count: owned.get(id) ?? 1, cost: it?.cost ?? 0, sell: it ? sellPrice(it) : 0 };
  });
  const equipped = m.equipped.map(id => rules.items.get(id)).filter((i): i is NonNullable<typeof i> => !!i);
  const problems = [...deck.problems];
  if (cls && m.hand.length !== cls.handSize) problems.push(`${m.hand.length} of ${cls.handSize} cards in hand.`);
  const label = (id: string) => rules.modifiers.get(id)?.label ?? id;
  const perks: PerkLine[] = rules.classPerks(m.classId).map(p => ({ id: p.id, text: plain(p.text), available: p.available, ticked: m.perks[p.id] ?? 0, add: p.add.map(label), remove: p.remove.map(label) }));
  // Perks the import ticked that the class sheet does not list stay visible as ids.
  for (const [id, n] of Object.entries(m.perks)) if (!perks.some(p => p.id === id)) perks.push({ id, text: id, available: n, ticked: n, add: [], remove: [] });
  const counts = new Map<string, number>();
  for (const id of deck.cards) { const label = rules.modifiers.get(id)?.label ?? id; counts.set(label, (counts.get(label) ?? 0) + 1); }
  const status = state ? levelUpStatus(state, m, rules) : null;
  const levelUp: LevelUpView | null = status && (status.ok || status.next !== null) ? {
    ok: status.ok, reason: status.ok ? '' : status.reason, newLevel: level + 1, newHp: cls ? maxHp(cls, level + 1) : 0, byProsperity: status.ok && status.byProsperity,
    choices: status.ok ? levelUpChoices([...rules.cards.values()], m.classId, m.ownedCards, level + 1).sort((a, b) => cardLevel(a) - cardLevel(b) || a.initiative - b.initiative)
      .map(c => ({ id: c.id, name: c.name, level: c.level, initiative: c.initiative, top: c.top.rows.map(plain), bottom: c.bottom.rows.map(plain), inHand: false, face: cardFace(c, c.id) })) : [],
  } : null;
  return {
    id: m.id, name: m.name, classId: m.classId, className: rules.className(m.classId), level, xp: m.xp, nextXp: nextLevelXp(level), gold: m.gold,
    maxHp: cls ? maxHp(cls, level) : 0, retired: m.retired, checks: m.checks, checksTotal: m.checksTotal ?? m.checks, maxChecks: MAX_CHECKMARKS, levelUp, perkPoints: m.perkPoints,
    handSize: cls?.handSize ?? 0, handCount: m.hand.length, hand: [...m.hand], ownedIds: [...m.ownedCards],
    cards: pool.map(c => ({ id: c.id, name: c.name, level: c.level, initiative: c.initiative, top: c.top.rows.map(plain), bottom: c.bottom.rows.map(plain), inHand: handIds.has(c.id), face: cardFace(c, c.id) }))
      .sort((a, b) => Number(b.inHand) - Number(a.inHand) || a.initiative - b.initiative),
    perks, deck: [...counts].map(([label, count]) => ({ label, count })), deckProblems: deck.problems,
    items, itemProblems: equipProblems(equipped, level), smallSlots: smallItemSlots(level), problems, known: Boolean(cls),
  };
}

/** The scenarios a host can pick: the available ones, then any already completed (they can be replayed). */
export function scenarioLines(state: CampaignState, rules: CampaignRules): ScenarioLine[] {
  const all = [...rules.scenarios].map(([id, title]) => ({ id, title, status: state.scenarios[id] ?? 'locked' }));
  const open = all.filter(s => s.status === 'available');
  const done = all.filter(s => s.status === 'completed');
  // A campaign that knows nothing of its map (a new one) offers everything.
  return open.length || done.length ? [...open, ...done] : all;
}

export function campView(state: CampaignState, rules: CampaignRules, session: CampSession, revision: number, extra: { edition: string; limits?: string[]; startingGold?: number }): CampView {
  return {
    revision, campaign: state.name, ruleset: rules.ruleset, edition: extra.edition, startingGold: extra.startingGold ?? 0, session,
    factions: (rules.progress?.campaign?.factions ?? Object.keys(state.factions ?? {})).map(id => ({
      name: rules.progress?.labels.factions[id] ?? id, value: state.factions?.[id] ?? 0, max: factionMax(state, id),
    })),
    treasureHistory: (state.treasures ?? []).map(id => 'Treasure ' + id + ' — ' + (treasureText(rules, id) || 'See the scenario book')),
    members: state.members.map(m => memberView(m, rules, state)),
    classes: [...rules.classes.values()].filter(c => !state.unlockedClasses || !c.locked || state.unlockedClasses.includes(c.id)).map(c => ({ id: c.id, name: c.name, handSize: c.handSize })),
    scenarios: scenarioLines(state, rules),
    limits: extra.limits ?? [],
    shop: shopView(state, rules),
    flowchart: false,
  };
}

/** The host's extras: kept apart so a guest's view stays small. */
export function gmView(state: CampaignState, rules: CampaignRules): GmView {
  const cards: GmView['cards'] = {};
  const classes = new Set(state.members.map(m => m.classId));
  for (const c of rules.cards.values()) {
    if (!classes.has(c.classId)) continue;
    (cards[c.classId] ??= []).push({ id: c.id, name: c.name, level: c.level, initiative: c.initiative });
  }
  for (const list of Object.values(cards)) list.sort((a, b) => cardLevel({ level: a.level }) - cardLevel({ level: b.level }) || a.initiative - b.initiative);
  return {
    cards,
    items: [...rules.items.values()].map(i => ({ id: i.id, name: i.name, slot: i.slot, cost: i.cost })).sort((a, b) => a.name.localeCompare(b.name)),
    scenarios: [...rules.scenarios].map(([id, title]) => ({ id, title, status: state.scenarios[id] ?? 'locked' })),
    notes: Object.fromEntries(state.members.map(m => [m.id, m.notes])),
    campaign: { name: state.name, prosperityXp: state.prosperityXp, reputation: state.reputation, donations: state.donations, partyGold: state.partyGold, notes: state.notes },
  };
}
