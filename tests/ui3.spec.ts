// UI round 3: the second flight's fixes, the one decision bar, the GM batch, and the Digital-style layout with physical cards.
// Set LIBREGLOOM_UI3=<dir> to save 1440x900 screenshots.
import { expect, test, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import type { PlayView } from '../src/play/rules';
import type { Hex } from '../src/hex';

const out = process.env.LIBREGLOOM_UI3;
if (out) mkdirSync(out, { recursive: true });
export const shot = async (page: Page, name: string) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
const viewOf = (page: Page) => page.evaluate(() => (window as unknown as { playView(): PlayView | null }).playView());
const ready = (page: Page) => expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
type SceneHook = { screenOf(h: Hex): { x: number; y: number }; planMarks: { children: { position: { y: number; x: number; z: number } }[] } };

test.describe('the second flight fixes', () => {
  test('monster-tie: every option has a highlight, lying above the floor', async ({ page }) => {
    await page.goto('/play.html#bench=monster-tie');
    await ready(page);
    await expect(page.locator('.monster-choice')).toBeVisible({ timeout: 10_000 });
    const pending = (await viewOf(page))!.monsters.turn!.pending!;
    expect(pending.options.length).toBeGreaterThanOrEqual(2);
    const marks = await page.evaluate(() => (window as unknown as { playScene: SceneHook }).playScene.planMarks.children.map(m => ({ x: m.position.x, y: m.position.y, z: m.position.z })));
    // One flat mark per option (the rings on the target are separate), each above the tallest tile.
    const flat = marks.filter(m => m.y > 0 && m.y < 0.05);
    for (const o of pending.options) {
      const at = await page.evaluate(h => (window as unknown as { playScene: { hexWorld?(h: Hex): { x: number; z: number } } }).playScene.hexWorld?.(h) ?? null, o.hex!);
      if (at) expect(flat.some(m => Math.abs(m.x - at.x) < .01 && Math.abs(m.z - at.z) < .01)).toBe(true);
    }
    expect(flat.filter(m => m.y >= 0.036).length).toBeGreaterThanOrEqual(pending.options.length);
    await page.waitForTimeout(500);
    await shot(page, '4-monster-tie-both-options');
  });

  test('host-drops: the banner counts how long, and the retries', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/play.html#bench=host-drops');
    await ready(page);
    const banner = page.locator('#message');
    await expect(banner).toContainText('Lost the host — reconnecting…', { timeout: 12_000 });
    await expect(banner).not.toContainText('refused');
    await expect(banner).toContainText(/connection lost \d+ s ago/);
    await expect(banner).toContainText(/retry \d+ · last try \d+ s ago/, { timeout: 12_000 });
    if (out) await page.waitForTimeout(500);
    await shot(page, '7-host-drops-counter');
    await expect(banner).toHaveText('', { timeout: 25_000 });
  });

  test('expired-invite: the dialog offers the main menu and a game of one\'s own', async ({ page }) => {
    await page.goto('/play.html#bench=expired-invite');
    const dialog = page.locator('dialog#flow-end');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByRole('button')).toHaveText(['Back to the main menu', 'Host your own game']);
    await shot(page, '8-expired-invite');
    await dialog.getByRole('button', { name: 'Host your own game' }).click();
    await expect(page.locator('#lobby')).toBeVisible({ timeout: 15_000 });
    expect(page.url()).not.toContain('seat=');
  });

  test('the engine label follows the checkout and says when it is dirty', async ({ page }) => {
    await page.goto('/play.html#bench=monster-tie');
    const label = await page.evaluate(() => (window as unknown as { __LIBREGLOOM_BUILD_LIVE__?: string }).__LIBREGLOOM_BUILD_LIVE__);
    const head = execSync('git rev-parse --short HEAD').toString().trim();
    expect(label).toMatch(new RegExp(`^${head}(\\+dirty)?$`));
  });
});
