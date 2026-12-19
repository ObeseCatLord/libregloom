// What a character's cards in play promise their later abilities, and what they promise against damage.
// A card with an active bonus (round or persistent) puts its text rules to work: "on your next four
// attacks, add +2 Attack", "add poison to all your melee attacks this round", "negate the next
// damage". The rules live on the card (read by src/engine/text-rules.ts), so which are in force is
// worked out from the character's cards: the ones in the active area and the half played this turn.
// Pure: it reads the cards and counters and says what applies; the reducer spends the uses.
import type { Content } from '../play/content';
import type { Half, Hero } from '../play/rules';
import { readHalf, type HeroAct } from './hero-read';
import type { BonusRule, GuardRule, TextRule } from './text-rules';

/** A rule in force: where it comes from and how many uses it has left. */
export type Held = {
  card: number; half: Half; index: number; rule: TextRule; name: string;
  /** The card's use slots left (persistent bonuses with counted uses), else the sentence's count minus the uses spent; `null` is unlimited. */
  left: number | null;
};
export const ruleKey = (card: number, index: number) => `${card}:${index}`;

/** The rules the character holds: cards in the active area, and halves played this turn that put a bonus in play. `inProgress` is the half still being resolved (its own abilities come first). */
export function heldRules(content: Content, h: Hero, inProgress?: { card: number | 'basic'; half: Half } | null): Held[] {
  const sources: { card: number; half: Half }[] = [];
  for (const card of h.active) {
    const card_ = content.cards.get(card);
    if (!card_) continue;
    const played = h.activeHalves?.[card];
    const half: Half = played ?? (card_.top.active ? 'top' : 'bottom');
    sources.push({ card, half });
  }
  for (const u of h.used) if (u.card !== 'basic' && !sources.some(x => x.card === u.card) && !(inProgress && inProgress.card === u.card && inProgress.half === u.half)) sources.push({ card: u.card, half: u.half });
  const out: Held[] = [];
  for (const { card, half } of sources) {
    const raw = content.cards.get(card)?.[half];
    if (!raw) continue;
    const read = readHalf(raw);
    if (!read.active) continue;
    read.acts.forEach((a, index) => {
      if (a.kind !== 'rule') return;
      if (a.rule.kind === 'bonus' && a.rule.gate && !(h.unlocked ?? []).includes(ruleKey(card, index))) return;
      const slots = h.uses?.[card];
      const spent = h.ruleUses?.[ruleKey(card, index)] ?? 0;
      const count = a.rule.count;
      const left = slots !== undefined ? slots : count === null ? null : Math.max(0, count - spent);
      out.push({ card, half, index, rule: a.rule, name: content.cards.get(card)?.name ?? 'a card', left });
    });
  }
  return out.filter(x => x.left === null || x.left > 0);
}

type Perform = Extract<HeroAct, { kind: 'attack' | 'move' | 'heal' }>;

/** Whether a bonus rule covers an ability about to be performed (target spots are checked per target at the attack). */
export function covers(rule: BonusRule, act: HeroAct, conditions: readonly string[]): act is Perform {
  if (act.kind !== rule.to) return false;
  if (rule.needs && !conditions.includes(rule.needs)) return false;
  if (act.kind === 'attack') {
    if (rule.melee && !act.melee) return false;
    if (rule.ranged && (act.melee || act.range < 2)) return false;
    if (rule.single && (act.targets !== 1 || act.area)) return false;
  } else if (act.kind === 'heal') {
    if (rule.single && act.targets !== 1) return false;
  }
  return true;
}

/** Folds a rule into the ability: more attack, range, target, pierce, move or heal, conditions on the target, and doubling (applied after the additions). Returns a short phrase for the log. */
export function applyBonus(act: Perform, rule: BonusRule): string {
  const parts: string[] = [];
  const add = rule.add;
  if (act.kind === 'attack') {
    if (add.attack) { act.value += add.attack; parts.push(`+${add.attack} attack`); }
    if (add.range && !act.melee) { act.range += add.range; parts.push(`+${add.range} range`); }
    if (add.target && act.targets !== 'all') { act.targets += add.target; parts.push(`+${add.target} target`); }
    if (add.pierce) { act.pierce += add.pierce; parts.push(`pierce ${add.pierce}`); }
    for (const c of add.conditions) if (!act.conditions.includes(c) && c !== 'curse') { act.conditions.push(c); parts.push(c); }
    if (add.curse && !act.curse) { act.curse = true; parts.push('curse'); }
  } else if (act.kind === 'move') {
    if (add.move) { act.value += add.move; parts.push(`+${add.move} move`); }
  } else if (act.kind === 'heal') {
    if (add.heal) { act.value += add.heal; parts.push(`+${add.heal} heal`); }
    if (add.target && act.targets !== 'all') { act.targets += add.target; parts.push(`+${add.target} target`); }
  }
  return parts.join(', ');
}
/** Doubling goes last, once every addition is in. */
export function applyDouble(act: Perform): void { act.value *= 2; }

/** The guards of one kind that are in force. */
export function guards<K extends GuardRule['kind']>(held: Held[], kind: K): (Held & { rule: Extract<GuardRule, { kind: K }> })[] {
  return held.filter((x): x is Held & { rule: Extract<GuardRule, { kind: K }> } => x.rule.kind === kind);
}

/** A sentence for the log: what a rule gives. */
export function describeRule(rule: TextRule): string {
  switch (rule.kind) {
    case 'negate': return `negates the next ${rule.count ?? ''} source${rule.count === 1 ? '' : 's'} of ${rule.min > 1 ? `${rule.min} or more ` : ''}damage`.replace('  ', ' ');
    case 'defend': return `gives Shield ${rule.shield}${rule.retaliate ? `, Retaliate ${rule.retaliate}` : ''} against the next ${rule.count} attacks`;
    case 'disadvantage': return 'gives attacks against you disadvantage this round';
    case 'retaliateXp': return 'gives experience the next time the character retaliates';
    case 'favorite': return `keeps a token on the card: +${rule.attack} Attack to a ranged attack that moves it to the target`;
    case 'bonus': {
      const a = rule.add;
      const what = [a.attack ? `+${a.attack} attack` : '', a.move ? `+${a.move} move` : '', a.range ? `+${a.range} range` : '', a.target ? `+${a.target} target` : '', a.pierce ? `pierce ${a.pierce}` : '', a.heal ? `+${a.heal} heal` : '',
        ...a.conditions, a.curse ? 'curse' : '', a.double ? 'double the value' : ''].filter(Boolean).join(', ');
      const which = [rule.single ? 'single-target' : '', rule.melee ? 'melee' : '', rule.ranged ? 'ranged' : '', rule.to].filter(Boolean).join(' ');
      return `adds ${what} to ${rule.count === null ? `all your ${which}s` : `your next ${rule.count} ${which}s`}`;
    }
  }
}
