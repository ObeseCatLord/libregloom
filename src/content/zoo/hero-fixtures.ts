// Character turns in the rules zoo: one table per mechanic, each with the few original cards it needs.
// The table offers the legal moves, targets and placements for each action of a played half, in order.
import type { Card, Fixture, FixtureFigure } from '../../engine/fixture';
import type { GAction } from '../../import/ghs';

type Spot = [number, number];
const hero = (id: string, name: string, seat: number, at: Spot, extra: Partial<FixtureFigure> = {}): FixtureFigure =>
  ({ id, name, kind: 'hero', seat, at, hp: 10, maxHp: 10, initiative: 30, look: 'knight', ...extra });
const hound = (n: number, at: Spot, extra: Partial<FixtureFigure> = {}): FixtureFigure =>
  ({ id: `hound-${n}`, name: `Gravel Hound ${n}`, kind: 'monster', group: 'Gravel Hound', standee: n, at, hp: 6, initiative: 44, look: 'orc', ...extra });
const open = (cols: number, rows: number) => Array.from({ length: rows }, () => Array(cols).fill('.').join(' '));
const filler: Card = { id: 'hero-pause', name: 'Pause', initiative: 90, top: { text: 'Attack 1.', action: { attack: 1 } }, bottom: { text: 'Move 1.', action: { move: 1 } } };
const turn = (id: string, title: string, look: string, map: string[], figures: FixtureFigure[], cards: Card[], extra: Partial<Fixture> = {}): Fixture => ({
  schema: 1, id, title, category: 'Character turns', look, map, figures, cards: [...cards, filler], heroes: 'auto',
  hands: { rope: { hand: [...cards.map(c => c.id), filler.id] }, scribe: { hand: [filler.id, ...cards.map(c => c.id)] } }, ...extra,
});

export const heroFixtures: Fixture[] = [
  turn('hero-moves', 'Character moves', 'Play a move: the table lights every hex the card allows. Difficult ground costs 2, the hound blocks the way, the Scribe can be walked through but not stopped on, a jump clears all of it, and the door opens when you step on it.',
    ['. . . . . . . . . .', '. . # . : . ^ . . .', '. . . . . . . . | B.', '. . # : . . . . . B.', '. . . . . . . . . .'],
    [hero('rope', 'Ropewright', 0, [1, 2]), hero('scribe', 'Ember Scribe', 1, [2, 2]), hound(1, [4, 2])],
    [
      { id: 'hero-stride', name: 'Stride', initiative: 21, top: { text: 'Attack 1.', action: { attack: 1 } }, bottom: { text: 'Move 4.', action: { move: 4 } } },
      { id: 'hero-vault', name: 'Vault', initiative: 40, top: { text: 'Attack 1.', action: { attack: 1 } }, bottom: { text: 'Jump 3.', action: { move: 3, jump: true } } },
      { id: 'hero-glide', name: 'Glide', initiative: 55, top: { text: 'Attack 1.', action: { attack: 1 } }, bottom: { text: 'Fly 3.', action: { move: 3, fly: true } } },
    ], { hidden: ['B'] }),
  turn('hero-attacks', 'Character attacks', 'A ranged attack offers only the enemies in range and in sight: the wall hides one hound. Target 2 lets you pick up to two; each draws its own modifier. Attacking at range with an enemy next to you is made at disadvantage.',
    ['. . . . . . . .', '. . . - . . . .', '. . . - . . . .', '. . . . . . . .'],
    [hero('rope', 'Ropewright', 0, [1, 1]), hero('scribe', 'Ember Scribe', 1, [0, 3]), hound(1, [4, 0]), hound(2, [5, 2]), hound(3, [4, 3]), hound(4, [2, 0])],
    [
      { id: 'hero-bolt', name: 'Bolt', initiative: 18, top: { text: 'Attack 3, range 5, target 2, pierce 1, wound.', action: { attack: 3, range: 5, targets: 2, pierce: 1, conditions: ['wound'] } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
      { id: 'hero-jab', name: 'Jab', initiative: 33, top: { text: 'Attack 2.', action: { attack: 2 } }, bottom: { text: 'Move 3.', action: { move: 3 } } },
    ]),
  turn('hero-areas', 'Character areas', 'The Cleave covers three hexes round you: pick which way it faces. The Burst is placed anywhere you could target and turned to taste; every enemy in it takes its own attack, the Scribe in it does not.',
    open(9, 6),
    [hero('rope', 'Ropewright', 0, [2, 2]), hero('scribe', 'Ember Scribe', 1, [4, 2]), hound(1, [3, 2]), hound(2, [3, 1]), hound(3, [5, 3]), hound(4, [5, 4])],
    [
      { id: 'hero-cleave', name: 'Cleave', initiative: 25, top: { text: 'Attack 2 on the three hexes ahead.', action: { attack: 2, aoe: { melee: true, hexes: [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: 1 }] } } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
      { id: 'hero-burst', name: 'Burst', initiative: 45, top: { text: 'Attack 2, range 4, three hexes.', action: { attack: 2, range: 4, aoe: { hexes: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 1 }] } } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
    ]),
  turn('hero-forces', 'Character push and pull', 'Hook pulls the hound toward you as far as a legal path goes; Shove pushes it away, and the table shows each place it may end up: the trap and the rock bend the routes.',
    ['. . . . . . . .', '. . . . . . . .', '. . . . ^ . . .', '. . # . . . . .'],
    [hero('rope', 'Ropewright', 0, [1, 2]), hero('scribe', 'Ember Scribe', 1, [0, 0]), hound(1, [5, 2]), hound(2, [2, 2])],
    [
      { id: 'hero-hook', name: 'Hook', initiative: 20, top: { text: 'Attack 1, range 4. Pull 2.', action: { attack: 1, range: 4, pull: 2 } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
      { id: 'hero-shove', name: 'Shove', initiative: 38, top: { text: 'Attack 2. Push 2.', action: { attack: 2, push: 2 } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
    ]),
  turn('hero-support', 'Character support and summons', 'Mend heals an ally in range; Ward shields you and an ally; Hex puts muddle on an enemy; Call puts a pebble sprite in a hex beside you, and it acts after you.',
    open(8, 4),
    [hero('rope', 'Ropewright', 0, [2, 1]), hero('scribe', 'Ember Scribe', 1, [4, 1], { hp: 4, maxHp: 8 }), hound(1, [6, 1]), hound(2, [2, 3])],
    [
      { id: 'hero-mend', name: 'Mend', initiative: 22, top: { text: 'Heal 3, range 3.', action: { heal: 3, range: 3, ally: true } }, bottom: { text: 'Shield 1 for you and an ally within 2.', action: { shield: 1, range: 2, ally: true } } },
      { id: 'hero-hex', name: 'Hex', initiative: 36, top: { text: 'Muddle an enemy within 4.', action: { conditions: ['muddle'], range: 4 } }, bottom: { text: 'Retaliate 2.', action: { retaliate: 2 } } },
      { id: 'hero-call', name: 'Call', initiative: 52, top: { text: 'Attack 1.', action: { attack: 1 } }, bottom: { text: 'Summon a pebble sprite.', action: { summon: { name: 'Pebble Sprite', hp: 3, move: 2, attack: 2, range: 0 } } } },
    ]),
  turn('hero-elements', 'Character elements', 'Kindle infuses fire when your turn ends. Quench can consume that fire for +2 attack and an XP: if the fire is ready it asks which element to spend.',
    open(8, 3),
    [hero('rope', 'Ropewright', 0, [1, 1]), hero('scribe', 'Ember Scribe', 1, [0, 0]), hound(1, [3, 1], { hp: 9 })],
    [
      { id: 'hero-kindle', name: 'Kindle', initiative: 20, top: { text: 'Attack 2. Infuse fire.', action: { attack: 2, infuse: ['fire'] } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
      { id: 'hero-gust', name: 'Gust', initiative: 28, top: { text: 'Attack 2, range 3. Consume any element: +1 attack.', action: { attack: 2, range: 3, consume: ['any'], bonus: { attack: 1 } } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
      { id: 'hero-quench', name: 'Quench', initiative: 41, top: { text: 'Attack 2, range 3. Consume fire: +2 attack, 1 XP.', action: { attack: 2, range: 3, consume: ['fire'], bonus: { attack: 2, xp: 1 } } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
    ], { elements: { fire: 'strong', ice: 'strong' } }),
  turn('hero-bonuses', 'Character bonuses, loss and loot', 'Glow is a persistent shield with three uses, each worth XP as it is spent, and it is lost with the last. Purse earns 2 XP and loots; Dash is lost when played.',
    ['. . . $ . . .', '. . . . . . .', '. . . . . . .'],
    [hero('rope', 'Ropewright', 0, [1, 1]), hero('scribe', 'Ember Scribe', 1, [6, 2]), hound(1, [5, 0])],
    [
      { id: 'hero-glow', name: 'Glow', initiative: 24, top: { text: 'Shield 1 while active. Persistent, 3 uses.', persistent: true, uses: 3, action: { shield: 1, slots: [0, 1, 2] } }, bottom: { text: 'Move 2.', action: { move: 2 } } },
      { id: 'hero-purse', name: 'Purse', initiative: 43, top: { text: 'Attack 1. 2 XP.', action: { attack: 1, xp: 2 } }, bottom: { text: 'Move 2. Loot 2. Lost.', lost: true, action: { move: 2, loot: 2 } } },
    ]),
];

// The same table with the half resolved by hand (no `heroes: 'auto'`): playing Quench asks whether to consume the fire before the half is played.
const elementsByHand = heroFixtures.find(f => f.id === 'hero-elements')!;
heroFixtures.push({ ...elementsByHand, id: 'hero-elements-hand', title: 'Character elements, resolved by hand', heroes: undefined });

// Grant (rulebook p. 30-31): the ally performs the lent ability and decides how; the card is the Ropewright's.
const grantAbility = (text: string, ...subs: GAction[]): GAction => ({ type: 'custom', value: '', text, subActions: subs });
const lend: Card = { id: 'hero-lend', name: 'Lend a Hand', initiative: 20,
  top: { text: 'An ally may move 2.', actions: [grantAbility('One ally within Range 3 may perform, Move 2', { type: 'move', value: 2 })] },
  bottom: { text: 'An ally may attack 3; if they do, gain Experience and they suffer 2 damage.', actions: [grantAbility('One ally within Range 3 may perform, Attack 3, If they do, gain Experience and this ally suffers 2 damage.', { type: 'attack', value: 3 }, { type: 'custom', value: '', text: 'If they do, gain Experience and this ally suffers 2 damage.' })] } };
heroFixtures.push(turn('hero-commands', 'Character commands', 'Lend a Hand lets an ally within range perform an ability: the ally picks how it is done, and the card is the Ropewright\'s. If the ally attacks, the Ropewright gains Experience and the ally pays.',
  open(8, 4),
  [hero('rope', 'Ropewright', 0, [2, 1]), hero('scribe', 'Ember Scribe', 1, [2, 2]), hound(1, [3, 2], { hp: 20 }), hound(2, [6, 3], { hp: 20 })],
  [lend]));

// Tiles (rulebook p. 31): a card that creates an obstacle; the table lights the empty hexes next to the character and places the pick.
const grasp: Card = { id: 'hero-grasp', name: 'Grasp', initiative: 23,
  top: { text: 'Move 1.', action: { move: 1 } },
  bottom: { text: 'Create a 1-hex obstacle tile in an adjacent empty hex.', actions: [{ type: 'custom', value: '', text: 'Create a 1-hex obstacle tile in an adjacent empty hex.' }] } };
heroFixtures.push(turn('hero-tiles', 'Character tiles', 'Grasp creates an obstacle in an empty hex next to the Ropewright: the table lights the legal hexes (not the hound\'s, not the Scribe\'s), and the click places the obstacle on the board.',
  open(8, 4),
  [hero('rope', 'Ropewright', 0, [2, 1]), hero('scribe', 'Ember Scribe', 1, [2, 2]), hound(1, [3, 1], { hp: 20 })],
  [grasp]));
