// UI round 4, the table side: official icons, the locked-in hover and basic strips, condition tooltips, death and loot animations,
// the monster tie confirm, atomic GM commits, GM drag and the piece box. Set LIBREGLOOM_UI4=<dir> to save 1440x900 screenshots.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { PlayView } from '../src/play/rules';

const out = process.env.LIBREGLOOM_UI4;
if (out) mkdirSync(out, { recursive: true });
const shot = async (page: Page, name: string) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
const viewOf = (page: Page) => page.evaluate(() => (window as unknown as { playView(): PlayView | null }).playView());
const ready = (page: Page) => expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });

test.describe('cards locked in', () => {
  test('hovering a half lights the pairing half of the other card and dims what it rules out; each half shows the basic strip', async ({ page }) => {
    await page.goto('/play.html#bench=committed-cards');
    await ready(page);
    const cards = page.locator('.committed-cards .gcard.full');
    await expect(cards).toHaveCount(2);
    await shot(page, '1-hand-official-icons');
    await expect(page.locator('.committed-cards .gc-half.top .gc-basic')).toHaveCount(2);
    await expect(page.locator('.committed-cards .gc-half.bottom .gc-basic')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Basic Attack 2 (top)' })).toHaveCount(0);
    await cards.nth(0).locator('.gc-half.top').hover({ position: { x: 20, y: 12 } });
    await expect(cards.nth(0).locator('.gc-half.top')).toHaveClass(/hl-self/);
    await expect(cards.nth(0).locator('.gc-half.bottom')).toHaveClass(/hl-dim/);
    await expect(cards.nth(1).locator('.gc-half.top')).toHaveClass(/hl-dim/);
    await expect(cards.nth(1).locator('.gc-half.bottom')).toHaveClass(/hl-lit/);
    await page.waitForTimeout(250);
    await shot(page, '2-locked-in-hover');
    await page.mouse.move(700, 20);
    await expect(page.locator('.committed-cards .hl-lit, .committed-cards .hl-dim, .committed-cards .hl-self')).toHaveCount(0);
  });
});
