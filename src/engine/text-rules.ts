// Reads the plain-sentence abilities of a character card into rules the table can run: bonuses that
// apply to later abilities ("on your next four attacks, add +2 Attack", "add poison to all your melee
// attacks this round"), damage the character would suffer being negated or reduced, damage dealt to
// the figures around the character, and per-target extras on an attack ("add +1 Attack if the target
// is next to one of your allies"). Pure string grammar: it knows sentence shapes, not cards. A
// sentence it does not recognise stays with the table as "resolve by hand".
import type { HeroAct } from './hero-read';

export type RuleAdd = { attack: number; move: number; range: number; target: number; pierce: number; heal: number; double: boolean; conditions: string[]; curse: boolean };
export const noAdd = (): RuleAdd => ({ attack: 0, move: 0, range: 0, target: 0, pierce: 0, heal: 0, double: false, conditions: [], curse: false });

/** A bonus that applies to the character's later abilities while the card that gave it stays in play. */
export type BonusRule = {
  kind: 'bonus';
  /** Does nothing until the card's own action unlocks it (the half's tile action, paid for or declined). */
  gate?: boolean;
  to: 'attack' | 'move' | 'heal';
  melee?: boolean; ranged?: boolean; single?: boolean;
  /** Needs the character to hold this condition when the ability is performed. */
  needs?: string;
  /** How many abilities it covers (from the sentence): `null` when it lasts the round or while the card is in play. */
  count: number | null;
  /** Only against a target in this spot (checked per target, at the attack). */
  when?: 'allyAdjacent' | 'alone' | 'wallAdjacent' | 'shielded';
  /** "+(X+2) Attack, where X is the Shield value of the target": the attack added is `add.attack` plus the target's Shield. */
  plusShield?: boolean;
  add: RuleAdd;
};
/** Damage the character would suffer: negated outright, or met with shield and retaliate for the attack. */
export type GuardRule =
  | { kind: 'negate'; count: number | null; min: number }
  | { kind: 'defend'; count: number | null; shield: number; retaliate: number }
  | { kind: 'disadvantage'; count: null }
  /** Experience the next time the character's retaliate hurts an attacker. */
  | { kind: 'retaliateXp'; count: number | null };
export type TargetSpot = 'allyAdjacent' | 'alone' | 'obstacleAdjacent' | 'wallAdjacent' | 'negativeCondition' | 'objective' | 'samePrevious';
/** `each`: the attack and experience come once for every obstacle, objective or condition that counts ("for each"). */
export type TargetExtra = { when: TargetSpot; attack: number; xp: number; conditions: string[]; each?: boolean; /** Forced movement the extra adds ('the same enemy as the previous attack ability': Push 2). */ push?: number };
/** A character token kept on a card: +attack to a ranged attack by moving it to the target (Hatchet's Favorite). */
export type FavoriteRule = { kind: 'favorite'; count: null; attack: number };
export type TextRule = BonusRule | GuardRule | FavoriteRule;

/**
 * Manipulating tiles (rulebook p. 30): create, destroy or designate an overlay tile or a token on the map.
 * `range` 1 with `adjacent` is "an adjacent hex" (nobody is targeted, so no line of sight is needed); a larger range
 * names a hex, which needs line of sight (p. 19).
 */
export type TileAct = {
  kind: 'tile'; do: 'create' | 'destroy' | 'designate';
  /** `token`: a character token placed in an empty hex (not an overlay tile): the Enhancement Field. */
  what: 'obstacle' | 'trap' | 'destruction';
  count: number; range: number; adjacent: boolean;
  /** A trap's damage (absent: the scenario's trap damage) and the conditions it applies. */
  damage?: number; conditions: string[];
  /** Create: the hex must hold a destruction token. */ onToken?: boolean;
  /** Destroy: a tile in a hex the half's move entered. */ entered?: boolean;
  /** Destroy: the character may suffer this much damage instead (and the next action of the half is then unlocked either way). */ orHurt?: number;
  /** Performing this unlocks the rule `unlocks` actions later in the half. */ unlocks?: number;
  /** "If you do": experience, and what the character then performs. */ ifDo?: { xp: number; then: HeroAct[] };
  text: string;
};
/** Damage and conditions to the figures next to (or in or next to) the hex a tile action named. */
export type BlastAct = {
  kind: 'blast'; of: 'created' | 'destroyed' | 'designated' | 'target';
  who: 'allies' | 'enemies' | 'both'; reach: 'adjacent' | 'within';
  amount: number; conditions: string[]; xp: number; text: string;
};
/** What an attack does to the map: obstacles where targets stood, obstacles smashed by a push. */
export type AttackMap = { obstacleAt?: 'killed' | 'targeted'; killXp?: number; smash?: { damage: number; xp: number }; /** The character's Favorite token: `return` brings it back to its card, an object adds attack and experience against a target that has it. */ favorite?: 'return' | { attack: number; xp: number } };
export type Reading =
  | { kind: 'rule'; rule: TextRule }
  | { kind: 'damage'; amount: number; who: 'enemies' | 'allies' | 'both' | 'self' }
  | { kind: 'xpEach' }
  | { kind: 'extras'; extras: TargetExtra[]; bothAdvantage: boolean }
  | { kind: 'tile'; act: TileAct }
  | { kind: 'blast'; act: BlastAct }
  | { kind: 'attackMap'; map: AttackMap }
  /** The move may skip the traps it crosses; the loot of each hex it entered. */
  | { kind: 'moveFlag'; spare?: true; ignoreDifficult?: true }
  | { kind: 'lootEntered' }
  /** "advantage" printed under an attack. */
  | { kind: 'advantage' }
  /** "Target a different enemy within Range 2 of the target of the previous Attack ability". */
  | { kind: 'attackNear'; range: number }
  /** "Add +2 Move and gain Experience if you killed an enemy this round." */
  | { kind: 'moveIf'; move: number; xp: number }
  /** "where X is the number of hexes you have moved this turn". */
  | { kind: 'xIs'; what: 'moved' | 'dealt' }
  /** "One adjacent enemy that is adjacent to a wall suffers 2 damage." */
  | { kind: 'hurt'; amount: number; wall: boolean };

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


// ---- Manipulating tiles (rulebook p. 30) -----------------------------------------------------------
const negatives = ['poison', 'wound', 'muddle', 'immobilize', 'disarm', 'stun', 'brittle', 'bane', 'impair', 'infect', 'rupture'];
const positiveNames = ['strengthen', 'invisible', 'bless', 'ward', 'regenerate', 'safeguard', 'dodge', 'empower'];

/** What follows "perform," after destroying a tile: positive conditions on the character, or conditions and damage to the enemies around the tile. */
function readThen(rest: string): HeroAct[] | null {
  const parts = rest.split(/,\s*/).map(x => x.trim()).filter(Boolean);
  const out: HeroAct[] = [];
  const conditions: string[] = []; let blast: BlastAct | null = null; let self = false;
  for (const part of parts) {
    const lower = part.toLowerCase();
    let m: RegExpMatchArray | null;
    if (lower === 'self') self = true;
    else if (negatives.includes(lower) || positiveNames.includes(lower)) conditions.push(lower);
    else if ((m = part.match(/^Target all (enemies|allies) adjacent to the destroyed obstacle$/i))) blast = { kind: 'blast', of: 'destroyed', who: m[1].toLowerCase() as 'enemies' | 'allies', reach: 'adjacent', amount: 0, conditions: [], xp: 0, text: part };
    else if (blast && (m = part.match(/^Each target suffers (\d+) damage$/i))) blast.amount = Number(m[1]);
    else return null;
  }
  if (blast) { blast.conditions = conditions.filter(c => negatives.includes(c)); out.push(blast); }
  else if (self) for (const c of conditions) out.push({ kind: 'condition', condition: c, range: 0, targets: 1, self: true, ally: false, enemy: false });
  else return null;
  return out;
}

/** Reads the tile-manipulating sentences of a card: create, destroy and designate, and the damage that follows. `null` when any sentence is not one. */
function readTileText(raw: string, active: 'Round' | 'Persistent' | null): Reading[] | null {
  const text = clean(raw).replace(/\s*Square\s*[,.]?\s*/gi, ' ').replace(/\bhey\b/gi, 'hex').replace(/\ban enemies\b/gi, 'and enemies').replace(/\s+/g, ' ').trim();
  const sentences = text.split(/\.\s+(?=[A-Z])/).map(x => clean(x)).filter(Boolean);
  const out: Reading[] = [];
  let m: RegExpMatchArray | null;
  let last: TileAct | null = null;
  for (const sen of sentences) {
    // "You may push the target into hexes containing obstacles. In each case, destroy the obstacle, the target suffers 2 damage, and you gain Experience."
    if (/^You may push the target into hexes containing obstacles$/i.test(sen)) continue;
    if ((m = sen.match(/^In each case, destroy the obstacle, the target suffers (\d+) damage, and you gain Experience$/i))) {
      out.push({ kind: 'attackMap', map: { smash: { damage: Number(m[1]), xp: 1 } } });
      continue;
    }
    // "Add +1 Attack for each obstacle or objective adjacent to the target."
    if ((m = sen.match(/^Add \+(\d+) Attack for each obstacle or objective adjacent to the target$/i))) {
      out.push({ kind: 'extras', bothAdvantage: false, extras: [{ when: 'obstacleAdjacent', attack: Number(m[1]), xp: 0, conditions: [], each: true }] });
      continue;
    }
    // Create.
    if ((m = sen.match(/^(?:(For each target killed), gain Experience and c|C)reate (a|an|one|two|three|\d+) (.*)$/))) {
      const rest = m[3];
      const what = (rest.match(/\b(obstacle|trap)s?\b/i)?.[1] ?? '').toLowerCase() as 'obstacle' | 'trap' | '';
      const n = count(m[2]);
      if (!what || Number.isNaN(n)) return null;
      // Where the targets stood: obstacles in the featureless hexes they occupied.
      if (/featureless hex(?:es)? (?:each target previously occupied|they occupied)$/i.test(rest) && what === 'obstacle') {
        out.push({ kind: 'attackMap', map: { obstacleAt: m[1] ? 'killed' : 'targeted', ...(m[1] ? { killXp: 1 } : {}) } });
        continue;
      }
      const near = /\bin an? adjacent (?:empty )?hex\b/i.test(rest);
      const far = rest.match(/\bwithin Range (\d+)/i);
      if (!near && !far) return null;
      const dmg = rest.match(/(\d+)[- ]damage/i);
      const before = rest.split(/\btraps?\b/i)[0];
      const conditions = negatives.filter(c => new RegExp(`\\b${c}\\b`, 'i').test(before));
      const tail = rest.replace(/\bin an? adjacent (?:empty )?hex(?:es)?|\bin empty hexes\b|\bin an empty hex\b|\bwithin Range \d+|\bcontaining a destruction token|\b\d+[- ]damage\b|\b(?:1-hex|obstacle|trap)s?\b|\btiles?\b|\bhexe?s?\b|\bempty\b|\bin\b/gi, '').replace(/[\s,]+/g, ' ').trim();
      const leftover = tail.split(' ').filter(w => w && !negatives.includes(w.toLowerCase()));
      if (leftover.length) return null;
      last = { kind: 'tile', do: 'create', what, count: n, range: near ? 1 : Number(far![1]), adjacent: near, ...(dmg ? { damage: Number(dmg[1]) } : {}), conditions,
        ...(/containing a destruction token/i.test(rest) ? { onToken: true } : {}), text: sen };
      out.push({ kind: 'tile', act: last });
      continue;
    }
    // Destroy.
    if ((m = sen.match(/^Destroy (?:one|an?) (adjacent )?(obstacle|trap)(?: within Range (\d+))?(?: in a hex you entered with the move ability)?(?: or suffer (\d+) damage to add \+(\d+) Attack to your next (melee|ranged) attack this round|( to gain Experience))?$/i))) {
      const entered = /entered with the move ability/i.test(sen);
      if (!m[1] && !m[3] && !entered) return null;
      const act: TileAct = { kind: 'tile', do: 'destroy', what: m[2].toLowerCase() as 'obstacle' | 'trap', count: 1, range: m[3] ? Number(m[3]) : 1, adjacent: !m[3], conditions: [], ...(entered ? { entered: true } : {}), text: sen };
      if (m[4]) {
        if (!active) return null;
        act.orHurt = Number(m[4]); act.unlocks = 1;
        out.push({ kind: 'tile', act });
        out.push({ kind: 'rule', rule: { kind: 'bonus', gate: true, to: 'attack', count: 1, melee: m[6].toLowerCase() === 'melee' || undefined, ranged: m[6].toLowerCase() === 'ranged' || undefined, add: { ...noAdd(), attack: Number(m[5]) } } });
        last = act; continue;
      }
      if (m[7]) act.ifDo = { xp: 1, then: [] };
      last = act; out.push({ kind: 'tile', act });
      continue;
    }
    // "If you do, gain Experience and perform, Strengthen, Self"
    if (last && last.do === 'destroy' && (m = sen.match(/^If you do,? gain Experience(?: and perform,? (.+))?$/i))) {
      const then = m[1] ? readThen(m[1]) : [];
      if (!then) return null;
      last.ifDo = { xp: 1, then };
      continue;
    }
    // Designate.
    if ((m = sen.match(/^Designate one hex within Range (\d+) containing a destruction token$/i))) {
      last = { kind: 'tile', do: 'designate', what: 'destruction', count: 1, range: Number(m[1]), adjacent: false, conditions: [], text: sen };
      out.push({ kind: 'tile', act: last });
      continue;
    }
    // Damage around the tile.
    if ((m = sen.match(/^All (allies and enemies|enemies and allies|allies|enemies) (adjacent to the created tile|adjacent to the destroyed obstacle|adjacent to the target|in or adjacent to that hex) suffer (\d+) damage$/i))) {
      const of = /created/i.test(m[2]) ? 'created' : /destroyed/i.test(m[2]) ? 'destroyed' : /target/i.test(m[2]) ? 'target' : 'designated';
      out.push({ kind: 'blast', act: { kind: 'blast', of, who: /and/.test(m[1]) ? 'both' : /enem/.test(m[1]) ? 'enemies' : 'allies', reach: /^in or/i.test(m[2]) ? 'within' : 'adjacent', amount: Number(m[3]), conditions: [], xp: 0, text: sen } });
      continue;
    }
    // What a consume brings: "All allies adjacent to at least one created tile suffer 1 damage and gain ward, Experience."
    if ((m = sen.match(/^All allies adjacent to at least one created tile suffer (\d+) damage and gain (\w+)(?:,? (Experience))?$/i))) {
      out.push({ kind: 'blast', act: { kind: 'blast', of: 'created', who: 'allies', reach: 'adjacent', amount: Number(m[1]), conditions: [m[2].toLowerCase()], xp: m[3] ? 1 : 0, text: sen } });
      continue;
    }
    return null;
  }
  return out.length ? out : null;
}

/**
 * Reads one sentence. `active` says how the card stays in play: the sentence may promise a bonus only
 * when it does. Returns `null` for anything the table does not recognise.
 */
export function readSentence(raw: string, active: 'Round' | 'Persistent' | null): Reading[] | null {
  const t = clean(raw);
  let m: RegExpMatchArray | null;

  let f: RegExpMatchArray | null;
  if ((f = t.match(/^Place one of your character tokens on this card\. You may add \+(\d+) Attack to any of your ranged attacks by moving the token from this card to the target after the attack ability is resolved\. When the target dies, place the token on the hex in which it died\. If you loot that hex, return the token to this card$/i)) && active === 'Persistent') {
    return [{ kind: 'rule', rule: { kind: 'favorite', count: null, attack: Number(f[1]) } }];
  }
  if (/^If the target has your Favorite token, return the token to its card$/i.test(t)) return [{ kind: 'attackMap', map: { favorite: 'return' } }];
  if ((f = t.match(/^Add \+(\d+) Attack and gain Experience if the target has your Favorite token$/i))) return [{ kind: 'attackMap', map: { favorite: { attack: Number(f[1]), xp: 1 } } }];

  if (/^advantage$/i.test(t)) return [{ kind: 'advantage' }];
  if ((f = t.match(/^Target a different enemy within Range (\d+) of the target of the previous Attack ability$/i))) return [{ kind: 'attackNear', range: Number(f[1]) }];
  if ((f = t.match(/^Add \+(\d+) Move and gain Experience if you killed an enemy this round$/i))) return [{ kind: 'moveIf', move: Number(f[1]), xp: 1 }];
  if ((f = t.match(/^where X is the (number of hexes you have moved|amount of damage you have dealt) this turn$/i))) return [{ kind: 'xIs', what: /moved/i.test(f[1]) ? 'moved' : 'dealt' }];
  // "One adjacent enemy that is adjacent to a wall suffers 2 damage."
  if ((f = t.match(/^One adjacent (?:normal or elite )?enemy( that is adjacent to a wall)? suffers (\d+) damage$/i))) return [{ kind: 'hurt', amount: Number(f[2]), wall: Boolean(f[1]) }];
  // "Add Push 2, muddle and gain Experience if this attack targets the same enemy as the previous Attack ability."
  if ((f = t.match(/^Add Push (\d+), (\w+) and gain Experience if this attack targets the same enemy as the previous Attack ability$/i)) && conds.includes(f[2].toLowerCase())) {
    return [{ kind: 'extras', bothAdvantage: false, extras: [{ when: 'samePrevious', attack: 0, xp: 1, conditions: [f[2].toLowerCase()], push: Number(f[1]) }] }];
  }
  // "On your next melee attack targeting an enemy that has Shield, add +(X+2)Attack, where X is the Shield value of the target."
  if ((f = t.match(/^On your next (melee )?attack targeting an enemy that has Shield, add \+\(X\+(\d+)\)\s*Attack, where X is the Shield value of the target$/i)) && active) {
    return [{ kind: 'rule', rule: { kind: 'bonus', to: 'attack', count: 1, when: 'shielded', plusShield: true, ...(f[1] ? { melee: true } : {}), add: { ...noAdd(), attack: Number(f[2]) } } }];
  }

  if (/^Loot each hex you (?:entered|enter) with (?:the move ability|this movement)$/i.test(t)) return [{ kind: 'lootEntered' }];
  if (/^This movement is unaffected by difficult terrain$/i.test(t)) return [{ kind: 'moveFlag', ignoreDifficult: true }];
  if (/^You may choose not to spring traps in hexes you enter with this (?:movement|move)$/i.test(t)) return [{ kind: 'moveFlag', spare: true }];
  // Extras on the target: "Add +2 Attack and gain Experience for each negative condition the target has."
  if ((f = t.match(/^Add \+(\d+) Attack( and gain Experience)? (for each negative condition the target has|if the target has a negative condition|if the target is adjacent to a wall|if the target is an objective)$/i))) {
    const when = /negative/i.test(f[3]) ? 'negativeCondition' : /wall/i.test(f[3]) ? 'wallAdjacent' : 'objective';
    return [{ kind: 'extras', bothAdvantage: false, extras: [{ when, attack: Number(f[1]), xp: f[2] ? 1 : 0, conditions: [], ...(/^for each/i.test(f[3]) ? { each: true } : {}) }] }];
  }
  if (/^Gain Experience the next time you retaliate this round$/i.test(t) && active === 'Round') return [{ kind: 'rule', rule: { kind: 'retaliateXp', count: 1 } }];

  if (/\b(?:obstacles?|traps?|destruction token|created tile|adjacent to the target|entered with the move)\b/i.test(t)) { const tiles = readTileText(raw, active); if (tiles) return tiles; }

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
  if ((m = t.match(/^On your ne(?:xt?) (\w+) ((?:[\w-]+ )*?)(attacks?|moves?|heals?)(?: abilit(?:y|ies))?(?: targeting enemies (adjacent to none of (?:their|its) allies|adjacent to a wall))?(?: while you have (\w+))?,? (?:add|gain) (.+?)(?: to the (?:attack|move|heal))?$/i))) {
    const n = count(m[1]); const to = kindOf(m[3]);
    if (!Number.isNaN(n) && to && active) {
      const q = ` ${m[2].toLowerCase()} `;
      const add = readAdd(m[6].replace(/\bto the (?:attack|move|heal)\b/i, '').trim());
      const known = q.trim().split(' ').filter(Boolean).every(w => ['single-target', 'melee', 'ranged', 'single', 'target', 'ability', 'abilities'].includes(w));
      if (add && known) {
        return [{ kind: 'rule', rule: {
          kind: 'bonus', to, count: n, add, ...(/single/.test(q) ? { single: true } : {}), ...(/ melee /.test(q) ? { melee: true } : {}), ...(/ ranged /.test(q) ? { ranged: true } : {}),
          ...(m[4] ? { when: /wall/.test(m[4]) ? 'wallAdjacent' as const : 'alone' as const } : {}), ...(m[5] ? { needs: m[5].toLowerCase() } : {}),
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
