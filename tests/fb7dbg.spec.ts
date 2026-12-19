import { expect, test } from '@playwright/test';
test('dbg', async ({ page }) => {
  await page.goto('/play.html#bench=gm-drag');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const w = window as any; const v = w.playView();
    const busy = new Set([...v.figures.map((f: any) => `${f.hex.q},${f.hex.r}`), ...v.board.props.flatMap((p: any) => p.hexes.map((h: any) => `${h.q},${h.r}`))]);
    const hex = v.board.rooms[0].tiles.find((t: any) => !busy.has(`${t.q},${t.r}`));
    w.playSubmit({ type: 'gm', edit: { kind: 'terrain', hex, terrain: 'trap' } });
    await new Promise(r => setTimeout(r, 1500));
    const at = w.playScene.screenOf(hex);
    const out: any = { hex, at, props: w.playView().board.props.map((p: any) => [p.id, p.kind, p.hex]), picks: [] };
    for (const [dx, dy] of [[0,0],[0,-6],[0,6],[8,0],[-8,0]]) out.picks.push(w.playScene.pickAt(at.x + dx, at.y + dy));
    out.pickables = w.playScene.pickables?.length;
    return out;
  });
  console.log('DBG', JSON.stringify(r));
});
