// Board tokens: a trap and coins say what they are on the pointer and on a click, a placed obstacle has a look, and in GM mode a
// trap or a heap of coins is dragged to another hex like a figure. Set LIBREGLOOM_FB7=<dir> to save 1440x900 screenshots. @visual ones draw.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { Hex } from '../src/hex';
import type { PlayView } from '../src/play/rules';

const out = process.env.LIBREGLOOM_FB7;
if (out) mkdirSync(out, { recursive: true });
const shot = async (page: Page, name: string) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
type SceneHook = { screenOf(h: Hex): { x: number; y: number }; moving(): boolean; draggingToken(): string | null };
const viewOf = (page: Page) => page.evaluate(() => (window as unknown as { playView(): PlayView | null }).playView()) as Promise<PlayView>;
const sceneAt = (page: Page, h: Hex) => page.evaluate(hex => (window as unknown as { playScene: SceneHook }).playScene.screenOf(hex), h);
const submit = (page: Page, action: unknown) => page.evaluate(a => (window as unknown as { playSubmit(a: unknown): void }).playSubmit(a), action);
const ready = (page: Page) => expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
const key = (h: Hex) => `${h.q},${h.r}`;

/** Floor hexes with nothing on them and nobody standing there. */
const freeHexes = (v: PlayView) => {
  const busy = new Set([...v.figures.map(f => key(f.hex)), ...v.board.props.flatMap(p => p.hexes.map(key))]);
  return v.board.rooms.filter(r => r.revealed).flatMap(r => r.tiles).filter(t => !busy.has(key(t)));
};
/** Free hexes whose screen points are clear of the HUD and at least 90px apart. */
async function visibleFree(page: Page, v: PlayView, n: number) {
  const spots: { hex: Hex; x: number; y: number }[] = [];
  for (const hex of freeHexes(v)) {
    const at = await sceneAt(page, hex);
    if (at.x < 520 || at.x > 1050 || at.y < 150 || at.y > 520) continue;
    if (spots.every(s => Math.hypot(s.x - at.x, s.y - at.y) > 90)) spots.push({ hex, ...at });
    if (spots.length === n) break;
  }
  expect(spots.length).toBe(n);
  return spots.map(s => s.hex);
}

async function openGm(page: Page) {
  await page.goto('/play.html#bench=gm-drag');
  await ready(page);
  await page.waitForTimeout(1200);
}

test.describe('tokens', () => {
  test('a trap and coins say what they are when the pointer rests on them and when they are clicked', async ({ page }) => {
    await openGm(page);
    const v0 = await viewOf(page);
    const [a, b] = await visibleFree(page, v0, 2);
    await submit(page, { type: 'gm', edit: { kind: 'terrain', hex: a, terrain: 'trap' } });
    await submit(page, { type: 'gm', edit: { kind: 'coins', hex: b, coins: 3 } });
    await expect.poll(async () => (await viewOf(page)).board.props.filter(p => ['trap', 'loot'].includes(p.kind) && [key(a), key(b)].includes(key(p.hex))).length).toBe(2);
    await page.waitForTimeout(800);
    const v = await viewOf(page);
    const trap = v.board.props.find(p => p.kind === 'trap' && key(p.hex) === key(a))!;
    const coin = v.board.props.find(p => p.kind === 'loot' && key(p.hex) === key(b))!;
    const at = await sceneAt(page, a), ct = await sceneAt(page, b);
    await page.mouse.move(at.x, at.y);
    await expect(page.locator('#figure-tip')).toBeVisible();
    await expect(page.locator('#figure-tip')).toContainText('Trap');
    await expect(page.locator('#figure-tip')).toContainText(`${trap.value ?? v.board.tokens.trapDamage} damage`);
    await shot(page, 'trap-tip');
    await page.mouse.move(ct.x, ct.y);
    await expect(page.locator('#figure-tip')).toContainText('3 coins');
    await expect(page.locator('#figure-tip')).toContainText(`${3 * v.board.tokens.goldPerCoin} gold`);
    await shot(page, 'coin-tip');
    // A click opens the popup with the same lines.
    await page.mouse.click(ct.x, ct.y);
    await expect(page.locator('#prop-pop')).toBeVisible();
    await expect(page.locator('#prop-pop')).toContainText('3 coins');
    await shot(page, 'coin-popup');
    void coin;
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('#prop-pop')).toContainText('damage to the figure');
    await page.mouse.move(60, 400);
    await expect(page.locator('#figure-tip')).toBeHidden();
  });

  test('in GM mode a trap and a heap of coins are dragged to another hex, and coins dropped on coins add up', async ({ page }) => {
    await openGm(page);
    const v0 = await viewOf(page);
    const [a, b, c, d] = await visibleFree(page, v0, 4);
    await submit(page, { type: 'gm', edit: { kind: 'terrain', hex: a, terrain: 'trap' } });
    await submit(page, { type: 'gm', edit: { kind: 'coins', hex: b, coins: 2 } });
    await submit(page, { type: 'gm', edit: { kind: 'coins', hex: d, coins: 3 } });
    await expect.poll(async () => (await viewOf(page)).board.props.filter(p => ['trap', 'loot'].includes(p.kind)).length).toBeGreaterThanOrEqual(3);
    await page.waitForTimeout(800);
    const drag = async (from: Hex, to: Hex) => {
      const f = await sceneAt(page, from), t = await sceneAt(page, to);
      await page.mouse.move(f.x, f.y);
      await page.mouse.down();
      await page.mouse.move((f.x + t.x) / 2, (f.y + t.y) / 2, { steps: 4 });
      await page.mouse.move(t.x, t.y, { steps: 4 });
      expect(await page.evaluate(() => (window as unknown as { playScene: SceneHook }).playScene.draggingToken())).not.toBeNull();
      await expect(page.locator('#drag-note')).toContainText('Move the');
      await shot(page, `drag-${key(from)}`);
      await page.mouse.up();
    };
    await drag(a, c);
    await expect.poll(async () => (await viewOf(page)).board.props.some(p => p.kind === 'trap' && key(p.hex) === key(c))).toBe(true);
    expect((await viewOf(page)).board.props.some(p => p.kind === 'trap' && key(p.hex) === key(a))).toBe(false);
    await drag(b, d);
    await expect.poll(async () => (await viewOf(page)).board.props.find(p => p.kind === 'loot' && key(p.hex) === key(d))?.value).toBe(5);
    expect((await viewOf(page)).board.props.some(p => p.kind === 'loot' && key(p.hex) === key(b))).toBe(false);
    // Nothing was committed: the moves are GM edits waiting for Commit, one entry in the journal when they land.
    await expect(page.locator('#decision')).toContainText('GM changes');
    await shot(page, 'after-drag');
  });

  test('outside GM mode a token is not draggable: dragging it turns the camera, not the trap', async ({ page }) => {
    await openGm(page);
    const v0 = await viewOf(page);
    const [a, c] = await visibleFree(page, v0, 2);
    await page.getByRole('button', { name: 'GM mode' }).click();
    await expect(page.getByRole('button', { name: 'GM mode' })).toHaveAttribute('aria-pressed', 'false');
    await submit(page, { type: 'gm', edit: { kind: 'terrain', hex: a, terrain: 'trap' } });
    await expect.poll(async () => (await viewOf(page)).board.props.some(p => p.kind === 'trap' && key(p.hex) === key(a))).toBe(true);
    await page.waitForTimeout(500);
    const f = await sceneAt(page, a), t = await sceneAt(page, c);
    await page.mouse.move(f.x, f.y);
    await page.mouse.down();
    await page.mouse.move(t.x, t.y, { steps: 6 });
    expect(await page.evaluate(() => (window as unknown as { playScene: SceneHook }).playScene.draggingToken())).toBeNull();
    await page.mouse.up();
    expect((await viewOf(page)).board.props.some(p => p.kind === 'trap' && key(p.hex) === key(a))).toBe(true);
  });
});

test('@visual placed tokens have a look on the plain board: obstacle, trap, coins, rubble, hazard and a chest, dragged one lifts its look', async ({ page }) => {
  test.setTimeout(120_000);
  await openGm(page);
  const spots = await visibleFree(page, await viewOf(page), 6);
  const edits = [
    { kind: 'terrain', hex: spots[0], terrain: 'obstacle' }, { kind: 'terrain', hex: spots[1], terrain: 'trap' }, { kind: 'coins', hex: spots[2], coins: 3 },
    { kind: 'terrain', hex: spots[3], terrain: 'difficult' }, { kind: 'terrain', hex: spots[4], terrain: 'hazardous' }, { kind: 'chest', hex: spots[5] },
  ];
  for (const edit of edits) await submit(page, { type: 'gm', edit });
  await expect.poll(async () => (await viewOf(page)).board.props.filter(p => spots.some(s => key(s) === key(p.hex))).length).toBe(6);
  await page.waitForTimeout(2500);
  await shot(page, 'plain-tokens');
  const at = await sceneAt(page, spots[1]), to = await sceneAt(page, spots[3]);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move((at.x + to.x) / 2, (at.y + to.y) / 2 - 30, { steps: 5 });
  expect(await page.evaluate(() => (window as unknown as { playScene: SceneHook }).playScene.draggingToken())).not.toBeNull();
  await page.waitForTimeout(300);
  await shot(page, 'plain-token-dragging');
  await page.mouse.up();
});
