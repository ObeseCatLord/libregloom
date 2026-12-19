import { expect, test } from '@playwright/test';
type Hex = { q: number; r: number };
type W = { playView(): { revision: number; figures: { id: string; kind: string; hex: Hex }[]; board: { rooms: { tiles: Hex[] }[] } }; playSubmit(a: unknown): void; playScene: { pickAt(x: number, y: number): { figure?: string } | null; screenOf(h: Hex): { x: number; y: number }; moving(): boolean; figureAt(id: string): { x: number; z: number } | null } };
test('pick debug', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/play.html#bench=gh2e-1-four');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
  await page.waitForTimeout(2500);
  const out = await page.evaluate(async () => {
    const w = window as unknown as W; const v = w.playView();
    const hero = v.figures.find(f => f.kind === 'hero')!;
    const free = v.board.rooms[0].tiles.find(t => !v.figures.some(f => f.hex.q === t.q && f.hex.r === t.r))!;
    w.playSubmit({ type: 'move', figure: hero.id, hex: free, reason: 'dbg' });
    await new Promise(r => setTimeout(r, 3000));
    const v2 = w.playView();
    const at = w.playScene.screenOf(free);
    const picks: string[] = [];
    for (let k = -40; k <= 40; k += 8) picks.push(`${k}:${w.playScene.pickAt(at.x, at.y + k)?.figure ?? '-'}`);
    return { revision: [v.revision, v2.revision], free, at, figs: v2.figures.map(f => `${f.id}@${f.hex.q},${f.hex.r}`), picks, heroWorld: w.playScene.figureAt(hero.id) };
  });
  console.log('PICK', JSON.stringify(out));
});
