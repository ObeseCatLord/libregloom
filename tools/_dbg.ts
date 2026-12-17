import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { monsterStats } from '../src/play/text';
import { readParts } from '../src/engine/card-read';
const ed = process.argv[2]; const want = process.argv[3]; const max = Number(process.argv[4] ?? 15);
const dir = join(process.env.LIBREGLOOM_CACHE ?? join(homedir(), '.cache/libregloom'), ed);
const cards = JSON.parse(readFileSync(join(dir, 'monster-cards.json'), 'utf8'));
const monsters = JSON.parse(readFileSync(join(dir, 'monsters.json'), 'utf8'));
const seen = new Map<string, number>();
for (const card of cards) {
  const owner = monsters.find((m: any) => m.deck.includes(card.id) && !m.id.endsWith(':elite')) ?? monsters[0];
  const st = monsterStats(owner, 2, 3);
  const abilities = Object.entries(card.data?.Abilities ?? {});
  const parts = readParts(card, st, st.flying, { elementReady: () => true, consumed: [], players: 3, resolveClass: id => (monsters.some((m: any) => m.id === id) ? { classId: id, elite: false } : null) });
  parts.items.forEach((it, i) => {
    if (it.auto || !it.kind.includes(want)) return;
    const a = abilities[i]?.[1] ?? card.data?.Consumes;
    const k = JSON.stringify(a).replace(/\d+/g, 'N').slice(0, 260);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  });
}
for (const [k, v] of [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, max)) console.log(v, k);
