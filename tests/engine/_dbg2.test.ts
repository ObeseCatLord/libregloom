import { test } from 'node:test';
import { offsetToHex, hexToOffset } from '../../src/engine/fixture';
import { cardId, offer, onHeroTurn, table } from './helpers';
test('dbg', () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  const c: any = offer(t)!.choice;
  console.log(c.hexes.map((x: any) => `${hexToOffset(x.hex)}:${x.cost}:${x.notes.join('/')}`).join('\n'));
  console.log(t.state().figures.map(f => f.id + hexToOffset(f.hex)).join(' '));
});
