// Reads the plain-sentence abilities of a character card into rules the table can run: bonuses that
// apply to later abilities ("on your next four attacks, add +2 Attack", "add poison to all your melee
// attacks this round"), damage the character would suffer being negated or reduced, damage dealt to
// the figures around the character, and per-target extras on an attack ("add +1 Attack if the target
// is next to one of your allies"). Pure string grammar: it knows sentence shapes, not cards. A
// sentence it does not recognise stays with the table as "resolve by hand".

export type RuleAdd = { attack: number; move: number; range: number; target: number; pierce: number; heal: number; double: boolean; conditions: string[]; curse: boolean };
export const noAdd = (): RuleAdd => ({ attack: 0, move: 0, range: 0, target: 0, pierce: 0, heal: 0, double: false, conditions: [], curse: false });

/** A bonus that applies to the character's later abilities while the card that gave it stays in play. */
export type BonusRule = {
  kind: 'bonus';
  to: 'attack' | 'move' | 'heal';
  melee?: boolean; ranged?: boolean; single?: boolean;
  /** Needs the character to hold this condition when the ability is performed. */
  needs?: string;
  /** How many abilities it covers (from the sentence): `null` when it lasts the round or while the card is in play. */
  count: number | null;
  /** Only against a target in this spot (checked per target, at the attack). */
  when?: TargetSpot;
  add: RuleAdd;
};
/** Damage the character would suffer: negated outright, or met with shield and retaliate for the attack. */
export type GuardRule =
  | { kind: 'negate'; count: number | null; min: number }
  | { kind: 'defend'; count: number | null; shield: number; retaliate: number }
  | { kind: 'disadvantage'; count: null };
export type TargetSpot = 'allyAdjacent' | 'alone';
export type TargetExtra = { when: TargetSpot; attack: number; xp: number; conditions: string[] };
export type TextRule = BonusRule | GuardRule;
export type Reading =
  | { kind: 'rule'; rule: TextRule }
  | { kind: 'damage'; amount: number; who: 'enemies' | 'allies' | 'both' | 'self' }
  | { kind: 'xpEach' }
  | { kind: 'extras'; extras: TargetExtra[]; bothAdvantage: boolean };

const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, tree: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const count = (w: string) => words[w.toLowerCase()] ?? (/^\d+$/.test(w) ? Number(w) : NaN);
const conds = ['poison', 'wound', 'muddle', 'immobilize', 'disarm', 'stun', 'curse', 'brittle', 'bane', 'impair', 'infect', 'rupture'];
const clean = (t: string) => t.replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
const spot = (s: string): TargetSpot | null => (/adjacent to (any of )?your allies/i.test(s) ? 'allyAdjacent' : /adjacent to none of (its|their) allies/i.test(s) ? 'alone' : null);

/** The bonuses and conditions in "add +2 Attack, poison": null when something in it is not one the table applies. */
function readAdd(list: string): RuleAdd | null {
  const add = noAdd();
  for (const part of list.split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean)) {
    const plus = part.match(/^\+(\d+)\s*(Attack|Move|Range|Target|Heal)$/i);
    const pierce = part.match(/^Pierce\s+(\d+)$/i);
    if (plus) add[plus[2].toLowerCase() as 'attack'] += Number(plus[1]);
    else if (pierce) add.pierce += Number(pierce[1]);
    else if (part.toLowerCase() === 'curse') add.curse = true;
    else if (conds.includes(part.toLowerCase())) add.conditions.push(part.toLowerCase());
    else return null;
  }
  return add;
}
const kindOf = (w: string): 'attack' | 'move' | 'heal' | null => (/^attacks?$/i.test(w) ? 'attack' : /^moves?$/i.test(w) ? 'move' : /^heals?$/i.test(w) ? 'heal' : null);

/**
 * Reads one sentence. `active` says how the card stays in play: the sentence may promise a bonus only
 * when it does. Returns `null` for anything the table does not recognise.
 */
export function readSentence(raw: string, active: 'Round' | 'Persistent' | null): Reading[] | null {
  const t = clean(raw);
  let m: RegExpMatchArray | null;

  // "All adjacent allies and enemies suffer 1 damage."
  if ((m = t.match(/^All adjacent (allies and enemies|enemies and allies|enemies|allies) suffer (\d+) damage$/i))) {
    return [{ kind: 'damage', amount: Number(m[2]), who: /and/.test(m[1]) ? 'both' : /enem/.test(m[1]) ? 'enemies' : 'allies' }];
  }
  if ((m = t.match(/^Suffer (\d+) damage$/i))) return [{ kind: 'damage', amount: Number(m[1]), who: 'self' }];
  if (/^Gain Experience for each enemy targeted$/i.test(t)) return [{ kind: 'xpEach' }];

  // Per-target extras: "Add +2 Attack and gain Experience if the target is adjacent to any of your allies."
  if ((m = t.match(/^Add (?:\+(\d+) Attack|(poison|wound|muddle|immobilize|disarm|stun))(?: and gain Experience)? if the target is (adjacent to (?:any of your allies|none of (?:its|their) allies))$/i))) {
    const when = spot(m[3]);
    if (when) return [{ kind: 'extras', bothAdvantage: false, extras: [{ when, attack: Number(m[1] ?? 0), xp: /gain Experience/i.test(t) ? 1 : 0, conditions: m[2] ? [m[2].toLowerCase()] : [] }] }];
  }
  if ((m = t.match(/^Add (wound|poison|muddle) and gain Experience if the target is (adjacent to any of your allies)$/i))) {
    return [{ kind: 'extras', bothAdvantage: false, extras: [{ when: 'allyAdjacent', attack: 0, xp: 1, conditions: [m[1].toLowerCase()] }] }];
  }
  if ((m = t.match(/^Add \+(\d+) Attack if the target is adjacent to any of your allies, add \+(\d+) Attack if the target is adjacent to none of (?:its|their) allies, and gain advantage and Experience if both are true$/i))) {
    return [{ kind: 'extras', bothAdvantage: true, extras: [{ when: 'allyAdjacent', attack: Number(m[1]), xp: 0, conditions: [] }, { when: 'alone', attack: Number(m[2]), xp: 0, conditions: [] }] }];
  }

  // Guards: damage the character would suffer.
  if ((m = t.match(/^On the next (\w+) sources? of (?:(\d+) or more )?damage you would suffer, negate (?:that|the) damage$/i))) {
    const n = count(m[1]);
    if (!Number.isNaN(n)) return [{ kind: 'rule', rule: { kind: 'negate', count: n, min: Number(m[2] ?? 1) } }];
  }
  if (/^Negate the next damage you would suffer this round$/i.test(t) && active) return [{ kind: 'rule', rule: { kind: 'negate', count: 1, min: 1 } }];
  if ((m = t.match(/^On the next (\w+) sources? of damage from attacks targeting you, gain Shield (\d+)(?:, Retaliate (\d+))? for the attack$/i))) {
    const n = count(m[1]);
    if (!Number.isNaN(n)) return [{ kind: 'rule', rule: { kind: 'defend', count: n, shield: Number(m[2]), retaliate: Number(m[3] ?? 0) } }];
  }
  if (/^All attacks targeting you gain Disadvantage this round$/i.test(t) && active === 'Round') return [{ kind: 'rule', rule: { kind: 'disadvantage', count: null } }];

  // Bonuses for the next few abilities: "On your next four single-target ranged attack abilities, add +2 Attack to the attack."
  if ((m = t.match(/^On your ne(?:xt?) (\w+) ((?:[\w-]+ )*?)(attacks?|moves?|heals?)(?: abilit(?:y|ies))?(?: targeting enemies (adjacent to none of (?:their|its) allies))?(?: while you have (\w+))?,? (?:add|gain) (.+?)(?: to the (?:attack|move|heal))?$/i))) {
    const n = count(m[1]); const to = kindOf(m[3]);
    if (!Number.isNaN(n) && to && active) {
      const q = ` ${m[2].toLowerCase()} `;
      const add = readAdd(m[6].replace(/\bto the (?:attack|move|heal)\b/i, '').trim());
      const known = q.trim().split(' ').filter(Boolean).every(w => ['single-target', 'melee', 'ranged', 'single', 'target', 'ability', 'abilities'].includes(w));
      if (add && known) {
        return [{ kind: 'rule', rule: {
          kind: 'bonus', to, count: n, add, ...(/single/.test(q) ? { single: true } : {}), ...(/ melee /.test(q) ? { melee: true } : {}), ...(/ ranged /.test(q) ? { ranged: true } : {}),
          ...(m[4] ? { when: 'alone' as const } : {}), ...(m[5] ? { needs: m[5].toLowerCase() } : {}),
        } }];
      }
    }
  }
  // "On your next attack while you have invisible, double the value of the attack."
  if ((m = t.match(/^On your next (attack|move) while you have (\w+), double the value of the (?:attack|move)$/i)) && active) {
    const add = noAdd(); add.double = true;
    return [{ kind: 'rule', rule: { kind: 'bonus', to: kindOf(m[1])!, count: 1, add, needs: m[2].toLowerCase() } }];
  }
  // "Double the value of your next Move ability." / "Double the value of your next attack this round."
  if ((m = t.match(/^Double the value of your next (attack|move)(?: abilit(?:y|ies))?(?: this round)?$/i)) && active) {
    const add = noAdd(); add.double = true;
    return [{ kind: 'rule', rule: { kind: 'bonus', to: kindOf(m[1])!, count: 1, add } }];
  }
  // Bonuses that last: "Add +1 Attack to all your melee attacks this round." / "Add poison, muddle to all your melee attacks."
  if ((m = t.match(/^Add (.+?) to all your ((?:[\w-]+ )*?)(attacks?|moves?|heals?)(?: abilit(?:y|ies))?(?: this round)?$/i)) && active) {
    const to = kindOf(m[3]); const q = ` ${m[2].toLowerCase()} `;
    const add = readAdd(m[1]);
    const known = q.trim().split(' ').filter(Boolean).every(w => ['melee', 'ranged', 'single-target'].includes(w));
    if (to && add && known && (active === 'Persistent' || /this round$/i.test(t))) {
      return [{ kind: 'rule', rule: { kind: 'bonus', to, count: null, add, ...(/ melee /.test(q) ? { melee: true } : {}), ...(/ ranged /.test(q) ? { ranged: true } : {}), ...(/single/.test(q) ? { single: true } : {}) } }];
    }
  }
  // Augment boxes read the same way: "Augment Augment, Add poison, muddle to all your melee attacks."
  if ((m = t.match(/^Augment,? (?:Augment,? )?(Add .+)$/i))) return readSentence(m[1], active);
  return null;
}
