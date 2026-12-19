// What the table's icons and keywords mean, in a line or two each, for the hover tooltip (./tooltip.ts). The wording is the
// project's own short paraphrase of how the rules work, kept deliberately brief; it is not the rulebook text.
// Keyed by icon name, so a card icon, a status chip and an element orb all find their entry the same way.

export interface GlossEntry { name: string; text: string }

const ELEMENT_RULE = 'Abilities infuse it, which makes it strong. It wanes at the end of the round it was made in, goes out the round after, and a "Consume" line spends it for a bonus.';

export const GLOSSARY: Record<string, GlossEntry> = {
  // Conditions
  poison: { name: 'Poison', text: 'Every attack against it does 1 extra damage. A heal cures the poison and restores no HP that time.' },
  wound: { name: 'Wound', text: 'It takes 1 damage at the start of each of its turns. Any heal removes it. Poison is the one that makes attacks hurt more; wound is the one that ticks.' },
  immobilize: { name: 'Immobilize', text: 'It cannot make move abilities. It can still attack, and it can still be pushed or pulled. Ends after its next turn.' },
  disarm: { name: 'Disarm', text: 'It cannot make attack abilities (it can still move, heal and the rest). Ends after its next turn.' },
  stun: { name: 'Stun', text: 'It cannot use abilities or items on its next turn (a hero still plays cards for the initiative). Ends after that turn.' },
  muddle: { name: 'Muddle', text: 'Its attacks are made with disadvantage: draw two modifier cards and take the worse. Ends after its next turn.' },
  invisible: { name: 'Invisible', text: 'Enemies cannot pick it as a target or focus on it, unless they are adjacent. Ends after its next turn.' },
  strengthen: { name: 'Strengthen', text: 'Its attacks are made with advantage: draw two modifier cards and take the better. Ends after its next turn.' },
  curse: { name: 'Curse', text: 'A curse card is shuffled into the attack modifier deck: drawing it makes that attack miss (and it is then removed).' },
  bless: { name: 'Bless', text: 'A bless card is shuffled into the attack modifier deck: drawing it doubles that attack (and it is then removed).' },
  regenerate: { name: 'Regenerate', text: 'It heals 1 at the start of each of its turns, until it takes damage.' },
  ward: { name: 'Ward', text: 'The next damage it suffers is halved. Then the ward is gone.' },
  brittle: { name: 'Brittle', text: 'The next damage it suffers is doubled. Then the condition is gone. A heal removes it first.' },
  bane: { name: 'Bane', text: 'At the end of its next turn it takes a heavy hit (10 damage). A heal removes it before then.' },
  impair: { name: 'Impair', text: 'Its abilities are weakened until the end of its next turn. Apply the exact penalty by hand from the rules in use.' },
  safeguard: { name: 'Safeguard', text: 'Negative conditions put on it are turned aside, and the safeguard is used up.' },
  infect: { name: 'Infect', text: 'Crimson Scales condition: it stops healing from restoring HP, and a heal removes it. Tracked here; apply the rest by hand.' },
  rupture: { name: 'Rupture', text: 'Crimson Scales condition: a heal removes it. Tracked here; apply its effect by hand.' },
  dodge: { name: 'Dodge', text: 'Crimson Scales boon, tracked here: apply the effect by hand when it matters.' },
  empower: { name: 'Empower', text: 'Crimson Scales boon, tracked here: apply the effect by hand when it matters.' },
  enfeeble: { name: 'Enfeeble', text: 'Crimson Scales condition, tracked here: apply the effect by hand when it matters.' },
  chill: { name: 'Chill', text: 'Crimson Scales condition, tracked here: apply the effect by hand when it matters.' },
  // Elements
  fire: { name: 'Fire', text: ELEMENT_RULE },
  ice: { name: 'Ice', text: ELEMENT_RULE },
  air: { name: 'Air', text: ELEMENT_RULE },
  earth: { name: 'Earth', text: ELEMENT_RULE },
  light: { name: 'Light', text: ELEMENT_RULE },
  dark: { name: 'Dark', text: ELEMENT_RULE },
  any: { name: 'Any element', text: 'Whichever element you choose: a line that infuses or consumes "any" lets you pick.' },
  consume: { name: 'Consume', text: 'Spend that element (strong or waning) to get the bonus on this line. If it is not there, the bonus is skipped.' },
  infuse: { name: 'Infuse', text: 'The ability makes this element strong for the rest of the round, so later lines (yours or a friend\'s) can consume it.' },
  // Card marks
  lost: { name: 'Loss', text: 'Playing this half burns the card: it goes to the lost pile for the rest of the scenario instead of the discard pile, and a rest does not bring it back.' },
  persistent: { name: 'Persistent', text: 'The card stays in front of you instead of being discarded, and its effect keeps working until its uses run out or it is lost.' },
  xp: { name: 'Experience', text: 'Playing this half gives the hero that much experience.' },
  initiative: { name: 'Initiative', text: 'The lower the number, the earlier the card acts. Your lead card sets the initiative; a long rest acts at 99.' },
  basic: { name: 'Basic action', text: 'Instead of a printed half you can play a basic Attack 2 (in place of a top) or Move 2 (in place of a bottom). The other half still comes from a card.' },
  // Actions
  attack: { name: 'Attack', text: 'Damage a target in range: the value plus a draw from the attack modifier deck, minus its shield.' },
  move: { name: 'Move', text: 'Move up to that many hexes, around allies and monsters\' blockers; obstacles and enemies stop you, traps hurt.' },
  range: { name: 'Range', text: 'How many hexes away the target can be. Without it an attack must be adjacent.' },
  target: { name: 'Target', text: 'How many enemies the attack hits. Each target gets its own modifier draw.' },
  area: { name: 'Area', text: 'The pattern of hexes the attack covers; every enemy in it is a target.' },
  'target-hex': { name: 'Area', text: 'The pattern of hexes the attack covers; every enemy in it is a target.' },
  push: { name: 'Push', text: 'Move the target that many hexes straight away from you, after the attack hits. It stops at walls and takes any trap it is pushed into.' },
  pull: { name: 'Pull', text: 'Move the target that many hexes straight toward you, after the attack hits.' },
  pierce: { name: 'Pierce', text: 'The attack ignores that much of the target\'s shield.' },
  shield: { name: 'Shield', text: 'Reduces every attack\'s damage by that much until the end of the round (or the figure\'s next turn, for monsters).' },
  retaliate: { name: 'Retaliate', text: 'Whenever it is attacked from within range, the attacker takes that much damage back.' },
  heal: { name: 'Heal', text: 'Restore that much HP to a figure in range, up to its maximum. It also removes wound and poison (poison then heals nothing).' },
  loot: { name: 'Loot', text: 'Pick up coins and treasure in range, adjacent hexes included; they go to the hero who looted.' },
  jump: { name: 'Jump', text: 'The move ignores everything between its start and end hexes: obstacles, enemies and traps on the way.' },
  fly: { name: 'Fly', text: 'The move passes over obstacles and enemies and ignores traps on the way, but it must end on an open hex.' },
  teleport: { name: 'Teleport', text: 'Appear on a chosen open hex in range; nothing in between matters, and traps on the way do not fire.' },
};

/** The entry for an icon or keyword, when there is one. */
export const glossOf = (key: string): GlossEntry | undefined => GLOSSARY[key.toLowerCase()];
