// A simple headless player for imported scenarios: characters play their first two cards each round, walk toward the
// nearest enemy (or the nearest closed door when none is in sight), and attack the weakest target in reach. Monsters
// run on their own. It makes no tactical claims: it exists so a scenario can be run to a result without a browser
// (the sim's --autoplay, and the tests that need a scenario to end).
import { distance } from '../../src/engine/geometry';
import type { Hex } from '../../src/hex';
import type { Action, PlayState, PlayView, Rules } from '../../src/play/rules';

export interface Playable { rules: Rules; now(): PlayState; act(action: Action, seat?: number): PlayState }
export interface AutoResult { result: PlayState['result']; rounds: number; commands: number; stuck: string | null }

export function autoplay(t: Playable, maxRounds = 80): AutoResult {
  let commands = 0; let stuck: string | null = null;
  const act = (a: Action) => { commands++; return t.act(a); };
  const view = (): PlayView => t.rules.view([t.now()], 0) as PlayView;
  const aim = (s: PlayState, from: Hex): Hex | null => {
    const seen = s.revealed;
    const foes = s.figures.filter(f => f.alive && f.kind === 'monster' && seen.includes(f.room)).map(f => f.hex);
    const doors = s.props.filter(p => p.kind === 'door' && !p.open && !p.gone).map(p => p.hex);
    const goals = foes.length ? foes : doors;
    return goals.sort((a, b) => distance(from, a) - distance(from, b))[0] ?? null;
  };
  const playHalf = (heroId: string, card: number, half: 'top' | 'bottom') => {
    act({ type: 'use', card, half });
    for (let guard = 0; guard < 12 && t.now().heroTurn && !t.now().result; guard++) {
      const s = t.now(); const hero = (t.rules.view([s], 0) as PlayView).hero;
      const c = hero?.choice; const me = s.figures.find(f => f.id === heroId)!;
      try {
        if (!c) { act({ type: 'hero', step: { kind: 'done' } }); continue; }
        if (c.kind === 'move') {
          const goal = aim(s, me.hex);
          const best = goal ? [...c.hexes].sort((a, b) => distance(a.hex, goal) - distance(b.hex, goal))[0] : c.hexes[0];
          act(best && distance(best.hex, goal ?? best.hex) < distance(me.hex, goal ?? me.hex) ? { type: 'hero', step: { kind: 'move', hex: best.hex } } : { type: 'hero', step: { kind: 'skip' } });
        } else if (c.kind === 'attack') {
          if (c.area) {
            const a = c.area.anchors[0];
            act(a ? { type: 'hero', step: { kind: 'attack', anchor: a.hex, orient: a.orients[0] } } : { type: 'hero', step: { kind: 'skip' } });
          } else {
            const hp = (id: string) => s.figures.find(f => f.id === id)?.hp ?? 99;
            const targets = [...c.targets].sort((a, b) => hp(a) - hp(b)).slice(0, c.count === 'all' ? c.targets.length : c.count);
            act(targets.length ? { type: 'hero', step: { kind: 'attack', targets } } : { type: 'hero', step: { kind: 'skip' } });
          }
        } else if (c.kind === 'targets') act({ type: 'hero', step: { kind: 'targets', targets: c.targets.slice(0, c.count === 'all' ? c.targets.length : c.count) } });
        else if (c.kind === 'force') act({ type: 'hero', step: { kind: 'force', hex: c.hexes[0].hex } });
        else if (c.kind === 'summon') act({ type: 'hero', step: { kind: 'summon', hex: c.hexes[0] } });
        else act({ type: 'hero', step: { kind: 'done' } });
      } catch { try { act({ type: 'hero', step: { kind: 'skip' } }); } catch { stuck = 'a character step was refused'; return; } }
    }
  };
  let rounds = 0;
  while (!t.now().result && rounds < maxRounds && !stuck) {
    const s = t.now();
    if (s.phase === 'select') {
      rounds++;
      for (const h of s.heroes.filter(x => !x.exhausted && !x.plan)) {
        if (h.hand.length >= 2) act({ type: 'plan', plan: { cards: [h.hand[0], h.hand[1]], lead: h.hand[0] }, hero: h.id });
        else act({ type: 'plan', plan: { rest: true }, hero: h.id });
      }
      if (t.now().phase === 'select') { stuck = 'selection did not close'; break; }
    } else if (s.phase === 'turns') {
      const e = s.order[s.turn];
      if (!e) { stuck = 'no current turn'; break; }
      if (e.kind === 'hero') {
        const h = s.heroes.find(x => x.id === e.id)!;
        try {
          if (h.plan && 'cards' in h.plan) { const [a, b] = h.plan.cards; playHalf(h.id, a, 'top'); if (!t.now().result) playHalf(h.id, b, 'bottom'); }
          else if (h.plan && 'rest' in h.plan && !h.rested) act({ type: 'long-rest', lose: h.discard[h.discard.length - 1] });
          if (!t.now().result) act({ type: 'end-turn' });
        } catch (error) { stuck = `${h.member.name}: ${(error as Error).message}`; }
      } else { try { act({ type: 'end-turn' }); } catch (error) { stuck = `monster turn: ${(error as Error).message}`; } }
    } else { stuck = `phase ${s.phase}`; }
  }
  return { result: t.now().result, rounds, commands, stuck };
}
