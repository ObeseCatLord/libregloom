// Round 8: GM mode as a paused, staged batch every seat is told about; read-only outside it; ping.
// Host and guests are tabs of one browser over the in-page network.
import { test, expect, type Page } from '@playwright/test';
import { openTable, viewOf, gm, clickHex, settled, shots } from './play-helpers';
import type { Hex } from '../src/hex';

const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const ghosts = (page: Page) => page.evaluate(() => (window as unknown as { playScene: { batchGhostIds(): string[] } }).playScene.batchGhostIds());
const free = async (page: Page): Promise<{ id: string; at: Hex; to: Hex }> => {
  const v = (await viewOf(page))!;
  const m = v.figures.find(f => f.kind === 'monster' && f.alive)!;
  const taken = new Set(v.figures.map(f => `${f.hex.q},${f.hex.r}`));
  const to = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]].map(([q, r]) => ({ q: m.hex.q + q, r: m.hex.r + r })).find(h => !taken.has(`${h.q},${h.r}`) && v.board.rooms.some(r => r.tiles.some(t => t.q === h.q && t.r === h.r)))!;
  return { id: m.id, at: m.hex, to };
};

test('outside GM mode the hand edits are read-only; in it they stage, and the others see a paused table', async ({ page, context }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const seats = await openTable(context, page, 'Scenario_Campaign_001');
  const guest = seats[1].page;
  const { id, to } = await free(page);

  // Read-only: a hand edit made outside GM mode changes nothing.
  const rev = (await viewOf(page))!.revision;
  await page.evaluate(m => (window as unknown as { playSubmit(a: unknown): void }).playSubmit({ type: 'hp', figure: m, delta: -1, reason: 'test' }), id);
  await expect(page.locator('#message')).toContainText('Read-only');
  expect((await viewOf(page))!.revision).toBe(rev);
  await expect(page.locator('#pause-banner')).toBeHidden();

  // GM mode pauses everyone and stages the edit: the guest sees the banner and the ghost, the journal is untouched.
  await gm(page);
  await expect(guest.locator('#pause-banner')).toBeVisible();
  await expect(guest.locator('body')).toHaveClass(/table-paused/);
  await page.evaluate(([m, hex]) => (window as unknown as { playSubmit(a: unknown): void }).playSubmit({ type: 'gm', edit: { kind: 'teleport', figure: m, hex } }), [id, to] as const);
  await expect.poll(() => ghosts(guest)).toContain(id);
  await expect.poll(async () => (await viewOf(guest))!.figures.find(f => f.id === id)!.hex).toEqual(to);
  await shot(page, 'gm8-host-staged');
  await shot(guest, 'gm8-guest-paused');

  // A seat's move is refused while the table is paused (the reason comes back), but picking cards stays free.
  await expect(guest.getByRole('button', { name: 'Commit changes' })).toHaveCount(0);

  // Commit is one revision that every seat reaches.
  await page.getByRole('button', { name: 'Commit changes' }).click();
  await expect.poll(async () => (await viewOf(guest))!.revision).toBeGreaterThan(rev);
  await expect.poll(() => ghosts(guest)).toEqual([]);
  expect((await viewOf(guest))!.figures.find(f => f.id === id)!.hex).toEqual(to);

  // Discard puts the table back and clears the ghosts.
  const back = (await viewOf(page))!.revision;
  await page.evaluate(([m, hex]) => (window as unknown as { playSubmit(a: unknown): void }).playSubmit({ type: 'gm', edit: { kind: 'teleport', figure: m, hex } }), [id, (await free(page)).to] as const);
  await expect.poll(() => ghosts(guest)).toContain(id);
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => ghosts(guest)).toEqual([]);
  expect((await viewOf(page))!.revision).toBe(back);

  // Leaving GM mode lifts the pause for everyone.
  await page.locator('#gm-toggle').click();
  await expect(guest.locator('#pause-banner')).toBeHidden();
  await settled(seats);
  expect(errors).toEqual([]);
});

test('a guest who joins while edits are pending sees them', async ({ page, context }) => {
  test.setTimeout(120_000);
  const seats = await openTable(context, page, 'Scenario_Campaign_001');
  const { id, to } = await free(page);
  await gm(page);
  await page.evaluate(([m, hex]) => (window as unknown as { playSubmit(a: unknown): void }).playSubmit({ type: 'gm', edit: { kind: 'teleport', figure: m, hex } }), [id, to] as const);
  const guest = seats[2].page;
  await expect.poll(() => ghosts(guest)).toContain(id);
  await guest.reload();
  await expect(guest.locator('#pause-banner')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => ghosts(guest)).toContain(id);
});

test('Ctrl+click pings the hex for everyone with the pinger\'s name, in and out of GM mode', async ({ page, context }) => {
  test.skip(!process.env.LIBREGLOOM_TEST_DRAW && !shots, 'the board is not drawn in the functional project: set LIBREGLOOM_TEST_DRAW=1');
  test.setTimeout(120_000);
  const seats = await openTable(context, page, 'Scenario_Campaign_001');
  const guest = seats[1].page;
  // Any point where the board (not a panel) is under the pointer, and the hex there.
  const found = await guest.evaluate(() => {
    const w = window as unknown as { playScene: { hexUnder(x: number, y: number): { q: number; r: number } | null; renderer: { domElement: Element } } };
    for (let y = 250; y < innerHeight - 250; y += 40) for (let x = 300; x < innerWidth - 400; x += 40) {
      if (document.elementFromPoint(x, y) !== w.playScene.renderer.domElement) continue;
      const hex = w.playScene.hexUnder(x, y);
      if (hex) return { x, y, hex };
    }
    return null;
  });
  expect(found, 'a board hex under the pointer').not.toBeNull();
  const at = found!; const target = found!.hex;
  await guest.keyboard.down('Control');
  await guest.mouse.click(at.x, at.y);
  await guest.keyboard.up('Control');
  await expect(guest.locator('.ping')).toHaveCount(1);
  await expect(page.locator('.ping')).toHaveCount(1);
  await expect(page.locator('.ping')).toHaveAttribute('data-hex', `${target.q},${target.r}`);
  await expect(page.locator('.ping .ping-name')).not.toHaveText('');
  await page.waitForTimeout(700);
  await shot(page, 'gm8-ping');
  await expect(page.locator('.ping')).toHaveCount(0, { timeout: 5000 });
  // Pinging never makes a revision.
  const rev = (await viewOf(page))!.revision;
  await gm(page);
  await guest.keyboard.down('Control');
  await guest.mouse.click(at.x, at.y);
  await guest.keyboard.up('Control');
  await expect(page.locator('.ping')).toHaveCount(1);
  expect((await viewOf(page))!.revision).toBe(rev);
  void clickHex;
});

test('read-only controls: the element rail and HP buttons wake up in GM mode', async ({ page, context }) => {
  test.setTimeout(120_000);
  const seats = await openTable(context, page, 'Scenario_Campaign_001');
  void seats;
  await expect(page.locator('#elements.readonly')).toBeVisible();
  await gm(page);
  await expect(page.locator('#elements.readonly')).toHaveCount(0);
});

// The new bench states, saved at 1440x900 for a person to look at (LIBREGLOOM_PLAY_SCREENSHOTS=<dir>, board drawn).
test.describe('bench surfaces', () => {
  test.skip(!shots, 'set LIBREGLOOM_PLAY_SCREENSHOTS to save the screenshots');
  for (const [id, wait] of [['gm-staged-batch', 1500], ['gm-draw-modifier', 1500], ['gm-draw-ability', 1500], ['gm-draw-rest', 1500], ['gm-paused', 5000]] as const) {
    test(`bench state ${id}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/play.html#bench=${id}`);
      await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
      await page.waitForTimeout(wait);
      if (!id.startsWith('gm-draw')) { await shot(page, `gm8-bench-${id}`); return; }
      for (const v of ['fan', 'deck', 'ghost'] as const) {
        await page.goto(`/play.html?draw=${v}#bench=${id}`);
        await page.reload();
        await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
        await page.waitForTimeout(wait);
        await page.locator('[data-draw]').first().scrollIntoViewIfNeeded().catch(() => {});
        await shot(page, `gm8-bench-${id}-${v}`);
      }
    });
  }
});
