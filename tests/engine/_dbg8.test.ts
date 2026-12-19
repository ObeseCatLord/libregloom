import { test } from 'node:test';
import { onMonsterTurn, table } from './helpers';
test('dbg', () => {
  const base = table('monster-round', 3);
  const classId = base.state().figures.find(f => f.kind === 'monster')!.classId!;
  const t = onMonsterTurn(base, classId, 'off');
  const d = t.state().monsterDecks[classId];
  console.log('deck', JSON.stringify(d), 'order', JSON.stringify(t.state().order), 'turn', t.state().turn);
  const lr = table('long-rest', 5);
  console.log('hero', lr.state().heroes.map(h => [h.id, h.hand, h.discard, lr.state().phase]));
  const s = table('staged-x' as string, 1);
});
