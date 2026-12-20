// The bundled bench states. Every one is built on the rules zoo's own boards and cards (src/content/zoo),
// so they are safe to ship; a state saved from a table over a private import stays on the machine it was made on.
import { BENCH_SCHEMA, type CampPlan, type CampStep, type BenchSession, type BenchState, type BenchTable, type NetEvent, type Step } from './state';
import type { Hex } from '../hex';
import { offsetToHex } from '../engine/fixture';
import { bundledFixture } from '../content/zoo';
import type { CampResult } from '../camp/state';

const table = (id: string, group: string, title: string, label: string, rest: Omit<BenchTable, 'schema' | 'kind' | 'id' | 'group' | 'title' | 'label'>): BenchTable =>
  ({ schema: BENCH_SCHEMA, kind: 'table', id, group, title, label, ...rest });
const session = (id: string, group: string, title: string, label: string, rest: Omit<BenchSession, 'schema' | 'kind' | 'id' | 'group' | 'title' | 'label'>): BenchSession =>
  ({ schema: BENCH_SCHEMA, kind: 'session', id, group, title, label, ...rest });

const solo: Step = { solo: true };
const hex = (q: number, r: number): Hex => ({ q, r });

export const TABLE_GROUPS = ['Choosing cards', 'Your turn', 'Monsters', 'Rest and exhaustion', 'Exploring', 'GM mode', 'Endings', 'Replay'] as const;
export const SESSION_GROUPS = ['Camp', 'Hosting and joining', 'When the network misbehaves', 'Saved tables', 'Game files'] as const;

/** A table on a short network script: the host is gone from 4 s to 15 s, long enough to see the clock and a retry or two. */
const hostDrops: NetEvent[] = [{ at: 4000, mode: 'down' }, { at: 15000, mode: 'normal' }];

/** The host goes quiet without closing anything at 3 s, and is heard again at 14 s. */
const hostSilent: NetEvent[] = [{ at: 3000, mode: 'vanish' }, { at: 14000, mode: 'normal' }];

/** A table already two characters into a round, for the session states that need a table to talk about. */
const midRound = { source: { fixture: 'zoo/monster-round' }, steps: [{ choose: 'first' as const }, { endTurnsUntil: 'scribe' as const }] satisfies Step[], monsters: 'run' as const };

// ---- camp states: the bundled demo party (invented characters), with scripted peers -----------------------------
const V = 'lantern-vessa-thornwick', O = 'grave-orrin-ashgrove', M = 'tide-mirelle-dunmore', T = 'ember-tallow';
const SALT = 'salt-vault';
const assign = (at: number, who: number, member: string, to: number | null): CampStep => ({ at, who, act: { type: 'assign', member, to } });
const chat = (at: number, who: number, text: string): CampStep => ({ at, who, chat: text });
const ready = (at: number, who: number, on = true, seat?: number): CampStep => ({ at, who, act: { type: 'ready', on, seat } });
/** The host with three peers, who each take a character. */
const gathering: CampStep[] = [
  chat(700, 1, 'Evening all. The lantern is lit.'), assign(900, 1, V, 1), assign(1200, 2, O, 2), assign(1500, 0, M, 0), assign(1800, 3, T, 3),
  chat(2100, 2, 'Is the maul better than the flint for the vault?'), chat(2500, 3, 'Tallow is only level one, be kind.'),
];
const win: CampResult = {
  scenario: SALT, title: 'The Salt Vault', success: true, level: 1,
  members: [{ id: V, name: 'Vessa Thornwick', xp: 12, gold: 9, treasures: ['14'], checks: 1 }, { id: O, name: 'Orrin Ashgrove', xp: 10, gold: 4, treasures: [] }, { id: M, name: 'Mirelle Dunmore', xp: 11, gold: 6, treasures: [] }],
};
const camp = (id: string, title: string, label: string, plan: CampPlan, mode: NetEvent[] = []): BenchSession =>
  session(id, 'Camp', title, label, { scenario: 'camp', camp: plan, net: { mode: 'normal', script: mode } });
const rejoin: NetEvent[] = [{ at: 5000, mode: 'refuse' }, { at: 8000, mode: 'normal' }];

export const benchStates: BenchState[] = [
  // ---- camp states ---------------------------------------------------------------------------------------------------
  camp('camp-host-three-peers', 'The host with three peers in camp', 'Three friends join, chat and take characters; Bram drops out at 2 s and shows as away from about 9 s.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 2300, who: 2, away: true }, ready(3000, 1)],
  }),
  // ---- round 8: control by character --------------------------------------------------------------------------------
  camp('camp-control-people', 'The people panel: who controls what', 'Wren and Bram take characters, Sorrel only watches; the host sees take, give and remove beside each name.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [assign(500, 0, V, 1), assign(700, 0, O, 2), chat(1200, 3, 'I will just watch for now.'), ready(1800, 1, true, 1)],
  }),
  camp('camp-control-uncontrolled', 'Ready with a watcher and a bench', 'Wren is ready and is the only one playing; Sorrel only watches and the unplayed characters sit on the bench, so nothing is waited for.', {
    view: 'host', peers: ['Wren', 'Sorrel'], steps: [assign(500, 0, V, 1), assign(700, 0, T, null), ready(1500, 1, true, 1), chat(2000, 2, 'Watching along.')],
  }),
  camp('camp-control-watching', 'A guest with no character', 'Fennick joined with nothing to play: a note says to take a character, and nothing waits for them.', {
    view: 'guest', named: 'Fennick', peers: ['Bram', 'Sorrel'], steps: [assign(500, 0, V, 2), assign(800, 0, O, 3), chat(1200, 1, 'Take Tallow if you like, Fennick.')],
  }),
  camp('camp-guest-name', 'A guest opens an invitation', 'The name card comes first, before the guest sees the camp.', {
    view: 'guest', peers: ['Bram', 'Sorrel'], steps: [assign(500, 0, O, 2), assign(800, 0, T, 3), chat(1200, 1, 'Anyone here yet?')],
  }),
  camp('camp-guest-joined', 'A guest, once in camp', 'Fennick has joined; the host hands over the lantern bearer and the others talk.', {
    view: 'guest', named: 'Fennick', peers: ['Bram', 'Sorrel'], steps: [assign(500, 0, O, 2), assign(800, 0, T, 3), assign(1900, 0, V, 1), assign(2100, 0, M, 0), chat(2500, 1, 'Welcome, Fennick.'), chat(3000, 2, 'Mind the salt, it gets everywhere.')],
  }),
  camp('camp-character-modal', 'A character opened full size', 'The tide caller’s card: cards, the hand, the modifier deck, perks and items.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 3000, who: 0, open: M }],
  }),
  camp('camp-edit-perks-items', 'Editing perks and items', 'The lantern bearer has a perk point to spend; the host and the owner can change perks, items and the hand.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 3000, who: 0, open: V }],
  }),
  camp('camp-modal-items', 'Items as an inventory', 'Orrin’s card: the paper doll with a two-handed maul, the inventory under it. Drag an item into a slot and out again.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 3000, who: 0, open: O }],
  }),
  camp('camp-modal-hand', 'The hand as cards you drag', 'Orrin’s hand and the cards he owns: drag a card in or out, and rearrange the hand.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 3000, who: 0, open: O }],
  }),
  camp('camp-everyone-ready', 'Everyone is ready', 'A scenario is chosen and every seat with a character is ready: Start is lit.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 3000, who: 0, act: { type: 'scenario', id: SALT } }, ready(3300, 1), ready(3500, 2), ready(3700, 3), ready(3900, 0)],
  }),
  camp('camp-start-anyway', 'Start anyway', 'Two seats have not marked ready, so the host sees Start anyway.', {
    view: 'host', peers: ['Wren', 'Bram', 'Sorrel'], steps: [...gathering, { at: 3000, who: 0, act: { type: 'scenario', id: SALT } }, ready(3300, 1), ready(3900, 0)],
  }),
  camp('camp-return-after-win', 'Back at camp after a win', 'The results sit above the party: experience and gold already added to the characters.', {
    view: 'host', peers: ['Wren', 'Bram'], last: win, steps: [assign(500, 1, V, 1), assign(700, 2, O, 2), assign(900, 0, M, 0), chat(1500, 1, 'That went better than the zoo.')],
  }),
  camp('camp-reconnect-camp', 'A guest reconnects into camp', 'The link drops at 5 s and returns at 8 s; the guest lands back in camp.', {
    view: 'guest', named: 'Fennick', peers: ['Bram', 'Sorrel'], steps: [assign(1800, 0, V, 1), assign(2000, 0, O, 2), chat(2500, 1, 'Did anyone else lose the link?')],
  }, rejoin),
  camp('camp-reconnect-table', 'A guest reconnects into a running table', 'The host starts the scenario at 2.8 s; the link drops at 5 s and returns at 8 s, to the table.', {
    view: 'guest', named: 'Fennick', peers: ['Bram', 'Sorrel'], steps: [assign(1500, 0, V, 1), assign(1600, 0, O, 2), assign(1700, 0, M, 0), ready(1900, 0, true, 0), ready(2000, 0, true, 1), ready(2100, 0, true, 2),
      { at: 2400, who: 0, act: { type: 'scenario', id: SALT } }, { at: 2800, who: 0, act: { type: 'start' } }],
  }, rejoin),

  // ---- table states ------------------------------------------------------------------------------------------------
  table('cards-three-heroes', 'Choosing cards', 'Choosing cards for three heroes', 'One tab, three hands, nothing chosen yet.', {
    source: { fixture: 'zoo/push-into-trap' }, steps: [solo], monsters: 'run',
  }),
  table('half-played-move', 'Your turn', 'A half played, a move to choose', 'The Ropewright played Stride’s bottom: move 4 is lit, the hound blocks the way.', {
    leadIn: 1, source: { fixture: 'zoo/hero-moves' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-vault', 'hero-stride'] } }, { endTurnsUntil: 'rope' }, { use: { card: 'hero-stride', half: 'bottom' } }],
  }),
  table('committed-cards', 'Your turn', 'Two cards committed, nothing played yet', 'The Ropewright\u2019s turn has begun: both chosen cards stand open at the left, each half with its own Use button.', {
    source: { fixture: 'zoo/hero-moves' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-vault', 'hero-stride'] } }, { endTurnsUntil: 'rope' }],
  }),
  table('card-faces', 'Your turn', 'Card faces with areas, elements and a loss', 'Burst and Cleave are committed: look at how the card faces read, line by line.', {
    source: { fixture: 'zoo/hero-areas' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-burst', 'hero-cleave'] } }, { endTurnsUntil: 'rope' }],
  }),
  table('aoe-placement', 'Your turn', 'Placing an area attack', 'Burst is played: choose where it lands and which way it faces.', {
    source: { fixture: 'zoo/hero-areas' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-burst', 'hero-cleave'] } }, { endTurnsUntil: 'rope' }, { use: { card: 'hero-burst', half: 'top' } }],
  }),
  // ---- round 8: moving and reading the board ----------------------------------------------------------------------
  table('move-draw-path', 'Your turn', 'Drawing a move', 'Stride\u2019s bottom is played: drag the Ropewright along the path you want (a loop back to where it started is fine), watch the points count down, then confirm.', {
    source: { fixture: 'zoo/hero-moves' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-vault', 'hero-stride'] } }, { endTurnsUntil: 'rope' }, { use: { card: 'hero-stride', half: 'bottom' } }],
  }),
  table('attack-targets', 'Your turn', 'Picking attack targets', 'Bolt\u2019s top is played: the hounds you can pick wear a breathing ring; click two and they turn solid and numbered, and the bar names them in order.', {
    source: { fixture: 'zoo/hero-attacks' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-bolt', 'hero-jab'] } }, { endTurnsUntil: 'rope' }, { use: { card: 'hero-bolt', half: 'top' } }],
  }),
  table('initiative-cards', 'Monsters', 'The initiative bar and its cards', 'Point at a portrait: its figures ring on the board and its card (a monster\u2019s ability card, or a hero\u2019s two) opens under it. Click one to centre and select it.', {
    source: { fixture: 'zoo/monster-round' }, monsters: 'run', steps: [solo, { choose: 'first' }],
  }),
  table('turn-cards-panel-hero', 'Your turn', 'A hero\u2019s turn cards in the figure panel', 'The Ropewright is selected: the two chosen cards sit in the figure panel, the same layout a monster group\u2019s card uses.', {
    source: { fixture: 'zoo/monster-round' }, monsters: 'run', ui: { inspect: 'rope' }, steps: [solo, { choose: 'first' }],
  }),
  table('turn-cards-panel-monster', 'Monsters', 'A monster group\u2019s card in the figure panel', 'A hound is selected: its group\u2019s ability card sits where a hero\u2019s two cards go.', {
    source: { fixture: 'zoo/monster-round' }, monsters: 'run', ui: { inspect: 'hound-1' }, steps: [solo, { choose: 'first' }],
  }),
  // ---- round 4 ---------------------------------------------------------------------------------------------------
  table('condition-tooltips', 'Your turn', 'Conditions on figures and cards', 'Poison and wound on the Ropewright, stun and muddle on a hound: hover a chip, a card icon or an element for what it does.', {
    source: { fixture: 'zoo/push-into-trap' }, monsters: 'run', ui: { actor: 'rope', inspect: 'rope' },
    steps: [solo, { choose: { rope: ['hook-and-haul', 'shoulder-check'] } }, { endTurnsUntil: 'rope' },
      { action: { type: 'condition', figure: 'rope', condition: 'poison', on: true, reason: 'bench' } }, { action: { type: 'condition', figure: 'rope', condition: 'wound', on: true, reason: 'bench' } }, { action: { type: 'condition', figure: 'hound-1', condition: 'stun', on: true, reason: 'bench' } }, { action: { type: 'condition', figure: 'hound-1', condition: 'muddle', on: true, reason: 'bench' } }],
  }),
  table('push-into-trap-death', 'Your turn', 'A push that ends in a trap', 'The hound is hurt and Shove pushes it two hexes: one end hex is the trap, and the trap will finish it.', {
    leadIn: 1, source: { fixture: 'zoo/hero-forces' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-shove', 'hero-hook'] } }, { endTurnsUntil: 'rope' }, { action: { type: 'hp', figure: 'hound-2', delta: -2, reason: 'bench' } },
      { use: { card: 'hero-shove', half: 'top' } }, { hero: { kind: 'attack', targets: ['hound-2'] } }],
  }),
  table('exhausted-animation', 'Rest and exhaustion', 'A hero falls', 'The Ember Scribe has just been felled: watch the figure tip over and the marker, then the turn order close up.', {
    leadIn: 1, source: { fixture: 'zoo/push-into-trap' }, monsters: 'off',
    steps: [solo, { action: { type: 'hp', figure: 'scribe', delta: -99, reason: 'bench' } }],
  }),
  table('gm-drag', 'Monsters', 'GM mode: drag a piece, spawn from the piece box', 'GM mode is on: drag a figure or pull a piece from the box, then Commit changes for one log entry.', {
    source: { fixture: 'zoo/push-into-trap' }, monsters: 'off', ui: { gm: true },
    steps: [solo],
  }),
  table('push-choice', 'Your turn', 'Where does the push end?', 'The attack hit; the hound may be pushed two hexes and the table picks where it lands.', {
    leadIn: 1, source: { fixture: 'zoo/hero-forces' }, monsters: 'run', ui: { actor: 'rope' },
    steps: [solo, { choose: { rope: ['hero-shove', 'hero-hook'] } }, { endTurnsUntil: 'rope' }, { use: { card: 'hero-shove', half: 'top' } },
      { hero: { kind: 'attack', targets: ['hound-2'] } }],
  }),
  table('monster-tie', 'Monsters', 'A monster turn paused on a tie', 'The hound could step to either of two hexes; it waits for the table to choose.', {
    leadIn: 1, source: { fixture: 'zoo/monster-tie' }, monsters: 'run', 
    steps: [solo, { choose: 'first' }, { endTurns: 2 }, { engine: true }],
  }),
  table('monster-mid-turn', 'Monsters', 'A monster group in the middle of its turn', 'The elite hound has planned its route and waits; Next figure plays it, one figure at a time.', {
    leadIn: 1, source: { fixture: 'zoo/monster-round' }, monsters: 'step', 
    steps: [solo, { choose: 'first' }, { endTurns: 3 }, { engineSteps: 1 }],
  }),
  table('resolve-by-hand', 'Monsters', 'A card the engine hands to the table', 'The engine could not play this ability card, so it lists the lines and waits for you.', {
    leadIn: 1, source: { fixture: 'zoo/monster-round' }, monsters: 'run', 
    steps: [solo, { choose: 'first' }, { endTurns: 3 },
      { action: { type: 'monster', step: { kind: 'manual', lines: ['Move 3, then attack 2.', 'The engine does not read this line; play it with the figures below.'] } } }],
  }),
  table('exhausted-hero', 'Rest and exhaustion', 'A hero with no cards left to play', 'Round 2 begins and the Ember Scribe, with one card and one discard, cannot play or rest: exhausted.', {
    source: { fixture: 'zoo/exhaustion' }, monsters: 'run', 
    steps: [solo, { action: { type: 'gm', edit: { kind: 'end-round' }, reason: 'the first round is played' } }],
  }),
  table('long-rest', 'Rest and exhaustion', 'A long rest', 'The Monk rested instead of choosing cards; now the table asks which discard to lose.', {
    source: { fixture: 'zoo/long-rest' }, monsters: 'run', ui: { actor: 'monk' },
    steps: [solo, { choose: { monk: 'rest' } }, { endTurnsUntil: 'monk' }],
  }),
  table('door-reveal', 'Exploring', 'A door opens on a new room', 'The Ropewright just stepped onto the door: room B and its two crawlers are on the board.', {
    leadIn: 1, source: { fixture: 'zoo/door-and-reveal' }, monsters: 'off', ui: { actor: 'rope' },
    steps: [solo, { action: { type: 'move', figure: 'rope', hex: hex(4, 1) } }],
  }),
  // ---- replay: the log open, so a replay can be started from any entry ------------------------------------------------
  table('replay-attack-draws', 'Replay', 'Replay an attack and its draw', 'The log is open over a few entries, among them an attack with a modifier draw. Press Replay on one.', {
    source: { fixture: 'zoo/hero-forces' }, monsters: 'run', ui: { actor: 'rope', drawer: 'history-panel' },
    steps: [solo, { choose: { rope: ['hero-shove', 'hero-hook'] } }, { endTurnsUntil: 'rope' }, { action: { type: 'hp', figure: 'hound-2', delta: -2, reason: 'bench' } },
      { use: { card: 'hero-shove', half: 'top' } }, { hero: { kind: 'attack', targets: ['hound-2'] } }],
  }),
  table('replay-door-and-ruling', 'Replay', 'Replay a door and a GM ruling', 'The Ropewright opened room B, then the host moved a figure by ruling. Replay the door, or the ruling.', {
    source: { fixture: 'zoo/door-and-reveal' }, monsters: 'off', ui: { actor: 'rope', drawer: 'history-panel' },
    steps: [solo, { action: { type: 'move', figure: 'rope', hex: hex(4, 1) } },
      { action: { type: 'gm-commit', actions: [{ type: 'gm', edit: { kind: 'teleport', figure: 'scribe', hex: hex(3, 0) } }], summary: ['Ember Scribe moved by hand'], note: 'ruling' } }],
  }),
  table('replay-reset', 'Replay', 'Reset to an earlier revision', 'Five entries in the log. Press Restore on an early one: the confirm lists what it would undo.', {
    source: { fixture: 'zoo/conditions-gallery' }, monsters: 'off', ui: { drawer: 'history-panel' },
    steps: [solo, ...[9, 8, 7].map((hp): Step => ({ action: { type: 'gm-commit', actions: [{ type: 'gm', edit: { kind: 'hp', figure: 'rope', hp } }], summary: [`Ropewright HP ${hp}`] } })),
      { action: { type: 'attack', attacker: 'rope', target: 'hound-1', value: 1 } }],
  }),
  table('scenario-won', 'Endings', 'The scenario is won', 'The last hound fell; the result banner and the end-of-scenario tools show.', {
    source: { fixtureInline: { ...bundledFixture('zoo/monster-tie')!, win: ['Kill all enemies'] } }, monsters: 'run', 
    steps: [solo, { choose: 'first' }, { endTurnsUntil: 'rope' }, { action: { type: 'attack', attacker: 'rope', target: 'hound-1', value: 9 } }],
  }),
  // ---- round 8: GM mode as a staged batch, and the draw pickers --------------------------------------------------
  table('gm-staged-batch', 'GM mode', 'GM mode: a staged batch', 'Three edits are waiting, none committed: a hound moved (ghost and arrow), a hound hurt, a trap added.', {
    source: { fixture: 'zoo/push-into-trap' }, monsters: 'off', ui: { gm: true, inspect: 'hound-1', stage: [
      { type: 'gm', edit: { kind: 'teleport', figure: 'hound-1', hex: offsetToHex(4, 3) } },
      { type: 'gm', edit: { kind: 'hp', figure: 'hound-2', hp: 2 } },
      { type: 'gm', edit: { kind: 'terrain', hex: offsetToHex(5, 2), terrain: 'trap' } }] },
    steps: [solo],
  }),
  table('gm-draw-modifier', 'GM mode', 'GM mode: name the modifier card', 'An attack in GM mode: the modifier draw is random unless the host names a card from the deck.', {
    source: { fixture: 'zoo/hero-forces' }, monsters: 'off', ui: { actor: 'rope', inspect: 'rope', gm: true, draw: 'fan' },
    steps: [solo, { choose: { rope: ['hero-shove', 'hero-hook'] } }, { endTurnsUntil: 'rope' }, { use: { card: 'hero-shove', half: 'top' } }],
  }),
  table('gm-draw-ability', 'GM mode', 'GM mode: name the monster ability card', 'GM mode, hounds yet to act: the host may swap the ability card they will play.', {
    source: { fixtureInline: { ...bundledFixture('zoo/monster-round')!, spareAbilities: { 'gravel-hound': [20, 60, 80] } } }, monsters: 'off', ui: { gm: true, inspect: 'hound-1', draw: 'deck' },
    steps: [solo, { choose: 'first' }],
  }),
  table('gm-draw-rest', 'GM mode', 'GM mode: pick the card a short rest loses', 'A short rest in GM mode: the lost card is random unless the host names one.', {
    source: { fixture: 'zoo/long-rest' }, monsters: 'off', ui: { gm: true, shortRest: 'monk', draw: 'ghost' },
    steps: [solo],
  }),
  table('scenario-lost', 'Endings', 'The scenario is lost', 'Both heroes are down.', {
    source: { fixtureInline: { ...bundledFixture('zoo/monster-tie')!, win: ['Kill all enemies'] } }, monsters: 'run', 
    steps: [solo, { action: { type: 'hp', figure: 'rope', delta: -99, reason: 'bench' } }, { action: { type: 'hp', figure: 'scribe', delta: -99, reason: 'bench' } }],
  }),

  // ---- session states ----------------------------------------------------------------------------------------------
  session('host-invite', 'Hosting and joining', 'Hosting a new table', 'A fresh online table: the seat links appear once the host has an identity on the network.', {
    scenario: 'host-invite', table: { source: { fixture: 'zoo/push-into-trap' }, steps: [], monsters: 'run' }, net: { mode: 'slow' },
  }),
  session('guest-joins', 'Hosting and joining', 'A guest joining', 'Seat 2 opens its invitation; the host answers slowly.', {
    scenario: 'guest-joins', table: { source: { fixture: 'zoo/push-into-trap' }, steps: [], monsters: 'run' }, net: { mode: 'slow' },
  }),
  session('gm-paused', 'Hosting and joining', 'The host has the table paused', 'The guest sees the pause banner, staged ghosts, a commit that animates, then a discard.', {
    scenario: 'gm-paused', table: { source: { fixture: 'zoo/push-into-trap' }, steps: [], monsters: 'off' }, net: { mode: 'normal' },
    gm: [{ at: 1500, enter: true },
      { at: 3000, stage: [{ type: 'gm', edit: { kind: 'teleport', figure: 'hound-1', hex: offsetToHex(4, 3) } }, { type: 'gm', edit: { kind: 'hp', figure: 'hound-2', hp: 2 } }] },
      { at: 9000, commit: 'Hound stepped back' },
      { at: 11000, stage: [{ type: 'gm', edit: { kind: 'teleport', figure: 'hound-2', hex: offsetToHex(6, 3) } }] },
      { at: 15000, discard: true }, { at: 17000, leave: true }],
  }),
  session('wrong-code', 'Hosting and joining', 'A wrong invitation code', 'The link is not an invitation at all.', {
    scenario: 'wrong-code', net: { mode: 'normal' },
  }),
  session('expired-invite', 'Hosting and joining', 'An expired invitation', 'A well-formed invitation from a table that has since been replaced.', {
    scenario: 'expired-invite', table: { source: { fixture: 'zoo/push-into-trap' }, steps: [], monsters: 'run' }, net: { mode: 'normal' },
  }),
  session('host-drops', 'When the network misbehaves', 'The host drops and the guest reconnects', 'Four seconds in the host drops out for eleven seconds, then comes back.', {
    scenario: 'host-drops', table: midRound, net: { mode: 'normal', script: hostDrops },
  }),
  session('host-silent', 'When the network misbehaves', 'The host goes quiet without closing', 'Three seconds in the host stops answering; the guest should say so within seconds, then recover at fourteen.', {
    scenario: 'host-silent', table: midRound, net: { mode: 'normal', script: hostSilent },
  }),
  session('seat-reopened', 'When the network misbehaves', 'A seat reopened while the old tab lingers', 'Three seconds in a second tab takes the same seat; the first is told.', {
    scenario: 'seat-reopened', table: midRound, net: { mode: 'normal' },
  }),
  session('saved-table', 'Saved tables', 'Loading a saved table', 'A table two characters into a round, opened from this browser’s storage.', {
    scenario: 'saved-table', table: { source: { fixture: 'zoo/monster-round' }, steps: [{ choose: 'first' }, { endTurnsUntil: 'scribe' }], monsters: 'run' }, net: { mode: 'normal' },
  }),
  session('old-save', 'Saved tables', 'A saved table from an older version', 'Saved before monsters and characters played themselves: the setup lacks those fields.', {
    scenario: 'old-save', table: { source: { fixture: 'zoo/monster-round' }, steps: [{ action: { type: 'claim', hero: 'rope', seat: 0 } }, { choose: 'first' }] }, net: { mode: 'normal' },
  }),
  session('unreplayable-save', 'Saved tables', 'A saved table that no longer replays', 'One command in the journal is refused by today’s engine.', {
    scenario: 'unreplayable-save', table: { source: { fixture: 'zoo/monster-round' }, steps: [solo] }, net: { mode: 'normal' },
  }),
  session('missing-import', 'Saved tables', 'A scenario whose private import is missing', 'No game files here: the lobby explains what to run.', {
    scenario: 'missing-import', net: { mode: 'normal' },
  }),
];

benchStates.push(
  session('assets-panel', 'Game files', 'The host\'s game files', 'The panel in the host\'s browser: what is stored (invented packs), what is shared with guests, delete and import buttons.', {
    scenario: 'assets-panel', net: { mode: 'normal' },
  }),
  session('assets-receive', 'Game files', 'A guest receives the host\'s art', 'Over a slow link the guest\'s empty browser fetches a small invented art pack and keeps it; the chip shows progress while the table is already usable.', {
    scenario: 'assets-receive', table: midRound, net: { mode: 'slow' },
  }),
  session('assets-resume', 'Game files', 'The host drops mid-transfer', 'The same transfer, with the host gone from 4 s to 15 s: the chip waits, then the guest carries on from what it kept.', {
    scenario: 'assets-receive', table: midRound, net: { mode: 'slow', script: hostDrops },
  }),
);

export const benchState = (id: string) => benchStates.find(s => s.id === id);
