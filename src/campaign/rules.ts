// Character rules between scenarios. Sources are first-edition Gloomhaven
// (GH rulebook sections named below) and Jaws of the Lion for its classes,
// which use the same leveling, perk and item-slot rules.
import type { ImportedCard, ImportedClass, ImportedItem, ImportedModifier, ImportedModifierDeck, ImportedPerk } from '../import/digital';

/** XP needed to reach levels 2-9. GH rulebook, "Character Level" table (also on every character mat); JotL identical. */
export const XP_FOR_LEVEL = [0, 0, 45, 95, 150, 210, 275, 345, 420, 500] as const;
/** Prosperity checkmarks needed for prosperity 2-9. GH campaign sheet / rulebook "Prosperity". */
export const PROSPERITY_FOR_LEVEL = [0, 0, 4, 9, 15, 22, 30, 39, 50, 64] as const;
export const MAX_LEVEL = 9;

export function levelForXp(xp: number) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= XP_FOR_LEVEL[level + 1]) level++;
  return level;
}
export function prosperityLevel(checks: number) {
  let level = 1;
  while (level < MAX_LEVEL && checks >= PROSPERITY_FOR_LEVEL[level + 1]) level++;
  return level;
}
/** Next level's XP, or null at level 9. */
export const nextLevelXp = (level: number) => (level >= MAX_LEVEL ? null : XP_FOR_LEVEL[level + 1]);

/** HP from the class's health table. GH rulebook "Leveling Up": max HP follows the character mat. */
export const maxHp = (cls: Pick<ImportedClass, 'health'>, level: number) => cls.health[Math.min(level, cls.health.length) - 1] ?? 0;

/** Card level as a number: X cards are part of the level-1 pool (GH "Character Level", "X" cards). */
export const cardLevel = (card: Pick<ImportedCard, 'level'>) => (typeof card.level === 'number' ? card.level : 1);

/**
 * Cards that may be added on reaching `newLevel`: the class's cards of level
 * 2..newLevel not yet owned. GH rulebook "Leveling Up": "add one new ability
 * card ... of a level equal to or lower than their new level".
 */
export function levelUpChoices(cards: ImportedCard[], classId: string, owned: number[], newLevel: number) {
  const have = new Set(owned);
  return cards.filter(c => c.classId === classId && typeof c.level === 'number' && c.level >= 2 && c.level <= newLevel && !have.has(c.id));
}

/** Small item slots: half the character level, rounded up. GH rulebook "Items". */
export const smallItemSlots = (level: number) => Math.ceil(level / 2);

/** Selling returns half the printed cost, rounded down. GH rulebook "Selling Items". */
export const sellPrice = (item: Pick<ImportedItem, 'cost'>) => Math.floor(item.cost / 2);

/** Three battle-goal checkmarks earn one perk. GH rulebook "Battle Goals". */
export const CHECKS_PER_PERK = 3;
/** The checkmark track holds 18: six perk marks at most come from battle goals. GH2E rulebook p. 15 (Battle Goals), p. 54 (Gaining Checkmarks). */
export const MAX_CHECKMARKS = 18;

/** Scenario-level bonus XP on success: 4 + 2 × scenario level. GH rulebook "Scenario Level" table. */
export const successXp = (scenarioLevel: number) => 4 + 2 * scenarioLevel;
/** Coin value by scenario level. GH rulebook "Scenario Level" table. */
export const GOLD_PER_COIN = [2, 2, 3, 3, 4, 4, 5, 6] as const;

/** Equip limits per slot. GH rulebook "Items": one head, body, legs; two hands or one two-handed; small items by level. */
export function equipProblems(items: Pick<ImportedItem, 'slot' | 'name'>[], level: number): string[] {
  // Editions spell slots differently (OneHand, onehand; SmallItem, small): compare them without case, spaces or dashes.
  const norm = (slot: string) => slot.toLowerCase().replace(/[\s_-]/g, '');
  const count = (...slots: string[]) => items.filter(i => slots.includes(norm(i.slot))).length;
  const problems: string[] = [];
  for (const slot of ['head', 'body', 'legs']) if (count(slot) > 1) problems.push(`More than one ${slot} item.`);
  if (count('onehand') + 2 * count('twohand') > 2) problems.push('More hand items than two hands.');
  if (count('smallitem', 'small') > smallItemSlots(level)) problems.push(`More than ${smallItemSlots(level)} small items at level ${level}.`);
  return problems;
}

/** Hand problems for the next scenario. GH rulebook "Scenario Setup": a hand of exactly the class's hand size, from owned cards at or below the character's level. */
export function handProblems(hand: number[], owned: number[], cards: Map<number, ImportedCard>, handSize: number, level: number): string[] {
  const problems: string[] = [];
  if (new Set(hand).size !== hand.length) problems.push('A card is in the hand twice.');
  const have = new Set(owned);
  for (const id of hand) {
    const card = cards.get(id);
    if (!have.has(id) || !card) problems.push(`Card ${card?.name ?? id} is not owned.`);
    else if (cardLevel(card) > level) problems.push(`${card.name} is above level ${level}.`);
  }
  if (hand.length !== handSize) problems.push(`Choose ${handSize} cards (${hand.length} chosen).`);
  return problems;
}

export interface ModifierDeck { cards: string[]; problems: string[]; ignoreScenarioEffects: boolean; ignoreItemEffects: boolean }

/**
 * Applies ticked perks, in perk order, to the standard 20-card deck.
 * GH rulebook "Perks": each tick adds and removes the listed cards; a removal
 * needs that card in the deck (Digital refuses such a perk as "Locked Perk").
 */
export function modifierDeck(base: ImportedModifierDeck, perks: ImportedPerk[], ticks: Record<string, number>): ModifierDeck {
  const cards = [...base.cards];
  const problems: string[] = [];
  let ignoreScenarioEffects = false; let ignoreItemEffects = false;
  for (const perk of perks) {
    for (let n = 0; n < (ticks[perk.id] ?? 0); n++) {
      for (const id of perk.remove) {
        const at = cards.indexOf(id);
        if (at < 0) problems.push(`${perk.text}: no ${id} left to remove.`);
        else cards.splice(at, 1);
      }
      cards.push(...perk.add);
      ignoreScenarioEffects ||= perk.ignoreScenarioEffects;
      ignoreItemEffects ||= perk.ignoreItemEffects;
    }
  }
  return { cards, problems, ignoreScenarioEffects, ignoreItemEffects };
}

/** Groups a deck into label × count rows for display. */
export function deckSummary(cards: string[], modifiers: Map<string, ImportedModifier>) {
  const counts = new Map<string, number>();
  for (const id of cards) {
    const label = modifiers.get(id)?.label ?? id;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const order = (label: string) => {
    const m = label.match(/^(Rolling )?(x2|null|[+-]\d+)?/);
    const v = m?.[2] === 'x2' ? 10 : m?.[2] === 'null' ? -10 : Number(m?.[2] ?? 0);
    return (m?.[1] ? 100 : 0) - v;
  };
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => order(a.label) - order(b.label) || a.label.localeCompare(b.label));
}
