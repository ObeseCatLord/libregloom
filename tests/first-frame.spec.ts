import { expect, test } from '@playwright/test';

// The first camera frame of GH2E scenarios 1 and 2 on the authored maps: the open room sits inside the clear middle of
// the screen (between the hand panel on the left, the toolbars along the top and the decision bar at the bottom) and
// is not pulled off-centre by a door deeper in the board. Reads the camera's matrices, so it runs without drawing.
// Needs the private GH2E import with authored layouts; skips without it.
type Hex = { q: number; r: number };
type W = { playView(): { board: { rooms: { revealed: boolean; tiles: Hex[] }[]; props: { kind: string; hex: Hex }[] } }; playScene: { screenOf(h: Hex): { x: number; y: number }; moving(): boolean } };

test.beforeEach(async ({ request }) => {
  const sc = await request.get('/private/gh2e/scenarios/1.json');
  test.skip(!sc.ok() || (await sc.json()).layout !== 'book', 'no private GH2E import with authored maps');
});

for (const state of ['gh2e-1-four', 'gh2e-1-two', 'gh2e-2-three']) {
  test(`the first frame of ${state} puts the open room in the clear middle of the screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(`/play.html#bench=${state}`);
    await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
    await page.waitForFunction(() => !(window as unknown as W).playScene.moving());
    await page.waitForTimeout(1200);
    const box = await page.evaluate(() => {
      const w = window as unknown as W, v = w.playView();
      const p = v.board.rooms.filter(r => r.revealed).flatMap(r => r.tiles).map(h => w.playScene.screenOf(h));
      return { x0: Math.min(...p.map(a => a.x)), x1: Math.max(...p.map(a => a.x)), y0: Math.min(...p.map(a => a.y)), y1: Math.max(...p.map(a => a.y)) };
    });
    // The hand panel is about 265 px wide, the decision bar starts near y = 780, the toolbars end near y = 110.
    expect(box.x0).toBeGreaterThan(280); expect(box.x1).toBeLessThan(1370);
    expect(box.y0).toBeGreaterThan(130); expect(box.y1).toBeLessThan(760);
    const middle = (box.y0 + box.y1) / 2;
    expect(middle).toBeGreaterThan(380); expect(middle).toBeLessThan(530);
  });
}
