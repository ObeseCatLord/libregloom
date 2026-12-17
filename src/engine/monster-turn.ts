// The monster driver: given a table that is on a monster group's turn, the next
// command the engine would play for it, or null when it must wait (for the
// players' pick, a hand-resolved card, a rollback hold, or a click in step mode).
// Pure and headless. The host's browser calls it after every command and submits
// what it returns; tests and the sim CLI do the same. Replaying a journal never
// calls it, so the commands it produced are all a replay needs.
//
// Rules followed (Gloomhaven rulebook, "Monster Turns"; Frosthaven p. 41-43):
// a group acts at its card's initiative, elites first and then by number; each
// figure moves and attacks as its focus and the card say, with the focus,
// destination and targets chosen by src/engine/monster-ai.ts. What the rules
// leave open stays a choice for the players (src/play/monster-state.ts).
import type { Content } from '../play/content';
import { conditionNames, type Action, type Figure, type PlayState, type Rules } from '../play/rules';
import { abilityLine, monsterCardLines } from '../play/text';
import { chosenOption, pendingOf, remaining, type MonsterCall } from '../play/monster-state';
import { boardOf } from './geometry';
import type { AiRuleSetId, MonsterAction } from './fixture';
import { planMonster, sceneFromBoard } from './monster-ai';

/** The rule set the monster AI follows on this table: Digital and first-edition imports use the Gloomhaven flags, Jaws of the Lion its own. */
export function aiRulesFor(content: Content): AiRuleSetId {
  switch (content.ruleset) {
    case 'jotl': return 'jotl';
    case 'gh2e': return 'gh2e';
    case 'fh': case 'cs': case 'fc': case 'toa': return 'fh';
    default: return /jotl/i.test(content.scenario.id) ? 'jotl' : 'gh';
  }
}

/** Keys on an ability that only change how the card is drawn. */
const inert = new Set(['AnimOverload', 'SkipAnim', 'ShowRange', 'ShowPlusX', 'ActiveBonusDuration', '', 'IgnoreMonsterColumnLayout', 'IgnoreMCLAdjustY', 'ShowArea', 'ShowTarget', 'GapBelow']);
const moveKeys = new Set(['Move', 'MoveIsBase', 'Jump']);
const attackKeys = new Set(['Attack', 'AttackIsBase', 'Range', 'RangeIsBase', 'Target', 'TargetIsBase', 'Conditions', 'Pierce', 'Filter', 'MultiPassAttack', 'Text']);
const selfKeys = new Set(['Shield', 'Retaliate', 'RetaliateRange', 'Filter']);
const healKeys = new Set(['Heal', 'Filter']);
/** Card text that only says whom an attack hits; any other text is a rule the engine does not run. */
const targetsAll = /^(Enemies Adjacent|\$Target_AllAdjacentEnemies\$)$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const names = (v: unknown): string[] => [v ?? []].flat().map(x => String(x).toLowerCase()).filter(Boolean);

export type CardRead = { call: MonsterCall; manual: null } | { call: null; manual: string[] };

/**
 * Reads the group's ability card for one figure: the move and attack to plan,
 * or the lines the engine does not run (elements, heals, summons, area attacks,
 * pushes and pulls, special rules). Shield and retaliate on the figure itself
 * are already applied when the turn starts, so they count as covered.
 */
export function readCard(content: Content, rules: Rules, s: PlayState, f: Figure): CardRead {
  const st = rules.figureStats(s, f);
  if (!st) return { call: null, manual: ['This figure has no monster stats.'] };
  const text = (move: number, mode: string, attack: MonsterCall['attack']) => [
    move ? `Move ${move}${mode === 'walk' ? '' : ` (${mode})`}` : '',
    attack ? `Attack ${attack.value}${attack.range ? `, range ${attack.range}` : ''}${attack.targets !== 1 ? `, target ${attack.targets}` : ''}${attack.pierce ? `, pierce ${attack.pierce}` : ''}${attack.conditions.length ? `, ${attack.conditions.join(' ')}` : ''}${attack.curse ? ', curse' : ''}` : '',
  ].filter(Boolean).join(', ');
  const flying = Boolean(f.flying || st.flying);
  const stat = (): MonsterCall['attack'] => (st.attack > 0 ? { value: st.attack, range: st.range > 1 ? st.range : 0, targets: Math.max(1, st.target), pierce: st.pierce, conditions: names(st.conditions).filter(c => conditionNames.includes(c as never)), curse: false } : null);
  // Fixture monsters have no ability cards: they move and attack with their printed stats.
  if (content.fixture) {
    // A fixture's AI case names the action its figure acts on (area attacks, several targets, a jump).
    const ai = content.fixture.ai;
    if (ai && ai.figure === f.id) {
      const a = ai.action;
      const attack: MonsterCall['attack'] = a.attack === undefined ? null
        : { value: a.attack, range: a.range ?? 0, targets: a.targets ?? 1, pierce: 0, conditions: [], curse: false, ...(a.aoe ? { aoe: a.aoe } : {}) };
      const mode = a.mode ?? 'walk';
      return { call: { move: a.move ?? 0, mode, flying: Boolean(a.flying || flying), attack, text: text(a.move ?? 0, mode, attack) }, manual: null };
    }
    const attack = stat();
    return { call: { move: st.move, mode: 'walk', flying, attack, text: text(st.move, 'walk', attack) }, manual: null };
  }
  const card = content.monsterCards.get(s.monsterDecks[f.classId]?.current ?? -1);
  if (!card?.data) return { call: null, manual: ['The ability card has no data to read.'] };
  const entries = Object.entries(card.data.Abilities ?? {});
  const lines = monsterCardLines(card, st, null);
  const manual: string[] = [];
  for (const [, c] of Object.entries(card.data.Consumes ?? {})) manual.push(lines.find(l => l.startsWith(`Consume ${[c.Elements ?? ''].flat().join(', ')}`)) ?? 'Consume an element.');
  let move: number | null = null; let mode: MonsterCall['mode'] = 'walk';
  let attack: MonsterCall['attack'] = null; let order = ''; let heal = 0;
  entries.forEach(([, a], i) => {
    const keys = Object.keys(a).filter(k => !inert.has(k));
    const line = abilityLine(entries[i][0], a, st, null);
    const uncovered = () => manual.push(line);
    if (a.TextOnly || (typeof a.MultiPassAttack === 'boolean' && a.MultiPassAttack)) { uncovered(); return; }
    if (num(a.Move) !== undefined) {
      if (keys.some(k => !moveKeys.has(k)) || move !== null) { uncovered(); return; }
      move = Math.max(0, a.MoveIsBase ? num(a.Move)! : st.move + num(a.Move)!);
      if (a.Jump === true) mode = 'jump';
      order += 'M';
    } else if (num(a.Attack) !== undefined) {
      const filter = a.Filter ?? 'Enemy';
      const adjacentText = typeof a.Text === 'string' && targetsAll.test(a.Text);
      const known = names(a.Conditions);
      if (keys.some(k => !attackKeys.has(k)) || filter !== 'Enemy' || attack || (a.Text !== undefined && !adjacentText) || known.some(c => c !== 'curse' && !conditionNames.includes(c as never))) { uncovered(); return; }
      const value = Math.max(0, a.AttackIsBase ? num(a.Attack)! : st.attack + num(a.Attack)!);
      const delta = num(a.Range);
      let range = a.RangeIsBase ? delta ?? 0 : delta === undefined ? st.range : st.range > 0 ? st.range + delta : 0;
      if (range <= 1) range = 0;
      let targets: number | 'all' = Math.max(1, st.target);
      const t = num(a.Target);
      if (t !== undefined) targets = t < 0 ? 'all' : Math.max(1, t);
      if (adjacentText) { if (range) { uncovered(); return; } targets = 'all'; }
      const conditions = [...new Set([...names(st.conditions), ...known.filter(c => c !== 'curse')])];
      if (conditions.some(c => !conditionNames.includes(c as never))) { uncovered(); return; }
      attack = { value, range, targets, pierce: st.pierce + (num(a.Pierce) ?? 0), conditions, curse: known.includes('curse') || names(st.conditions).includes('curse') };
      order += 'A';
    } else if (num(a.Heal) !== undefined && a.Filter === 'Self' && keys.every(k => healKeys.has(k)) && !heal) {
      // A heal on the figure itself. (Heals on allies in range are left to the table: the rules pick the ally missing the most HP, and ties are open.)
      heal = num(a.Heal)!;
    } else if ((a.Shield !== undefined || a.Retaliate !== undefined) && a.Filter === 'Self' && keys.every(k => selfKeys.has(k)) && [a.Shield, a.Retaliate].every(v => v === undefined || typeof v === 'number')) {
      // Applied by the turn's start (monsterCardDeltas).
    } else uncovered();
  });
  if (order === 'AM') manual.push('The card attacks before it moves.');
  if (manual.length) return { call: null, manual };
  const say = [heal ? `Heal ${heal}` : '', text(move ?? 0, mode, attack)].filter(Boolean).join(', ');
  return { call: { move: move ?? 0, ...(heal ? { heal } : {}), mode, flying, attack, text: say }, manual: null };
}

/**
 * The next command the engine plays for the monster group whose turn it is.
 * `force` is a click on Next: it acts even in step mode or on hold.
 */
export function nextMonsterAction(content: Content, rules: Rules, s: PlayState, opts: { force?: boolean } = {}): Action | null {
  if (s.result || s.phase !== 'turns') return null;
  const mode = s.monsterMode ?? 'off';
  const entry = s.order[s.turn];
  if (mode === 'off' || entry?.kind !== 'monster') return null;
  const mt = s.monsterTurn?.classId === entry.classId && s.monsterTurn.round === s.round ? s.monsterTurn : undefined;
  if (mt?.manual) return null;
  if (s.monsterHold && !opts.force) return null;
  const name = (id: string) => s.figures.find(f => f.id === id)?.name ?? id;
  if (mt && pendingOf(mt, name)) return null;
  try {
    if (mt?.figure) {
      const one = chosenOption(mt);
      if (!one) return null;
      if (mt.call?.heal && !mt.healed) return { type: 'monster', step: { kind: 'heal' } };
      if (!mt.moved && one.path.length > 1) return { type: 'monster', step: { kind: 'move' } };
      const todo = one.attacks.filter(id => !(mt.attacked ?? []).includes(id) && s.figures.find(f => f.id === id)?.alive);
      const first = mt.focusPick ?? one.focus[0];
      todo.sort((a, b) => Number(b === first) - Number(a === first));
      return todo.length ? { type: 'monster', step: { kind: 'attack', target: todo[0] } } : null;
    }
    // Elites first, then by number (rulebook: "Monster Turns").
    const group = s.figures.filter(f => f.alive && f.kind === 'monster' && f.classId === entry.classId && s.revealed.includes(f.room) && !(mt?.done ?? []).includes(f.id))
      .sort((a, b) => Number(b.elite) - Number(a.elite) || a.standee - b.standee);
    if (!group.length) return { type: 'end-turn' };
    if (mode === 'step' && !opts.force) return null;
    const f = group[0];
    const read = readCard(content, rules, s, f);
    if (!read.call) return { type: 'monster', step: { kind: 'manual', lines: read.manual } };
    const call = read.call;
    const action: MonsterAction = {
      move: call.move, mode: call.mode, ...(call.flying ? { flying: true } : {}),
      ...(call.attack ? { attack: call.attack.value, ...(call.attack.range ? { range: call.attack.range } : {}), targets: call.attack.targets, ...(call.attack.aoe ? { aoe: call.attack.aoe } : {}) } : {}),
    };
    const plan = planMonster(sceneFromBoard(boardOf(content, s), f.id), f.id, action, aiRulesFor(content), f.conditions);
    return { type: 'monster', step: { kind: 'plan', figure: f.id, plan, call } };
  } catch (error) {
    // Never skip a turn silently: fall back to the table's hands.
    return { type: 'monster', step: { kind: 'manual', lines: [`The engine could not plan this turn (${(error as Error).message}).`] } };
  }
}

/** Plays monster steps until the engine must wait; `commit` applies each command to the caller's table. Returns what it played. */
export function runMonsters(content: Content, rules: Rules, state: () => PlayState, commit: (action: Action) => void, opts: { force?: boolean; limit?: number } = {}): Action[] {
  const played: Action[] = [];
  for (let i = 0; i < (opts.limit ?? 200); i++) {
    const next = nextMonsterAction(content, rules, state(), i === 0 ? opts : {});
    if (!next) break;
    commit(next);
    played.push(next);
  }
  return played;
}

export { remaining };
