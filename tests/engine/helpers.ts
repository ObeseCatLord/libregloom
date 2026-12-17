// Shared helpers for the headless engine tests (node --test via tsx).
import { zooDeck, bundledFixture } from '../../src/content/zoo';
import { fixtureJournal, fixtureTable } from '../../src/engine/table';
import type { Fixture } from '../../src/engine/fixture';
import type { Action, PlayState } from '../../src/play/rules';

/** A fixture table with a running history: `act` applies a command as a seat and returns the new state. */
export function table(fixture: Fixture | string, seed = 7) {
  const f = typeof fixture === 'string' ? bundledFixture(fixture.includes('/') || fixture === 'salt-vault' ? fixture : `zoo/${fixture}`)! : fixture;
  if (!f) throw Error(`No fixture ${String(fixture)}`);
  const { content, rules } = fixtureTable(f, zooDeck);
  const journal = fixtureJournal(f, seed);
  const history: PlayState[] = rules.replay(journal);
  let n = 0;
  const act = (action: Action, seat = 0) => {
    const command = { id: `c${n++}`, revision: history.length - 1, seat, action };
    history.push(rules.apply(history, command));
    journal.commands.push(command);
    return history.at(-1)!;
  };
  const state = () => history.at(-1)!;
  const fig = (id: string) => state().figures.find(x => x.id === id)!;
  return { fixture: f, content, rules, journal, history, act, state, fig };
}

/**
 * Puts a fixture table on a monster group's turn: the heroes have acted, the group
 * holds its ability card, and monster turns run on their own (or as `mode` says).
 * The state is pushed onto the history directly, as a table that reached it by play would be.
 */
export function onMonsterTurn(t: ReturnType<typeof table>, classId: string, mode: 'run' | 'step' | 'off' = 'run', initiatives: Record<string, number> = {}) {
  const s = structuredClone(t.state());
  const heroes = s.heroes.filter(h => !h.exhausted).map((h, i) => ({ kind: 'hero' as const, id: h.id, initiative: initiatives[h.id] ?? 10, second: 50 + i }));
  s.order = [...heroes, { kind: 'monster', classId, initiative: 40 }];
  s.turn = heroes.length; s.phase = 'turns'; s.monsterMode = mode;
  s.monsterDecks[classId].current = t.content.monsters.get(classId)!.deck[0];
  s.event = `Test: ${classId} turn.`;
  t.history.push({ ...s, parentRevision: t.history.length - 1 });
  return t;
}
