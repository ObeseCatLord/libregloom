import { test, expect } from '@playwright/test';

test('tutorial, one-shot ping and the GM frame on an offline board', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto('/play.html#bench=gm-staged-batch');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30000 });
  await page.locator('#tutorial').click();
  await expect(page.locator('#lesson')).toContainText('Find your hero');
  await page.locator('#guide-next').click();
  await expect(page.locator('#lesson')).toContainText('Plan a round');
  await page.keyboard.press('Escape');
  await expect(page.locator('#guide')).toBeHidden();
  await page.locator('#ping-tile').click();
  await expect(page.locator('#ping-tile')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#ping-tile')).toHaveAttribute('aria-pressed', 'false');
  expect(await page.locator('body').evaluate(el => getComputedStyle(el, '::after').boxShadow)).toContain('inset');
  expect(errors).toEqual([]);
});

test('Ping marks a picked hex without selecting or moving its occupant', async ({ page }) => {
  await page.goto('/play.html?fixture=salt-vault&host=1');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30000 });
  const point = await page.evaluate(() => {
    const w = window as unknown as { playScene: { pickAt(x: number, y: number): { hex?: { q: number; r: number } } | null; renderer: { domElement: Element } } };
    for (let x = 400; x < innerWidth - 250; x += 20) for (let y = 200; y < innerHeight - 200; y += 20) {
      if (document.elementFromPoint(x, y) !== w.playScene.renderer.domElement) continue;
      const hex = w.playScene.pickAt(x, y)?.hex;
      if (hex) return { x, y, hex };
    }
    throw Error('No exposed board tile');
  });
  await page.locator('#ping-tile').click();
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.ping')).toHaveAttribute('data-hex', `${point.hex.q},${point.hex.r}`);
  await expect(page.locator('#ping-tile')).toHaveAttribute('aria-pressed', 'false');
});

test('plates show effective protection alongside conditions and treasure stays reviewable', async ({ page }) => {
  await page.goto('/play.html#bench=gm-staged-batch');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30000 });
  await page.evaluate(async () => {
    const { Plate } = await import(/* @vite-ignore */ '/src/play/plates.ts');
    const { showTreasure } = await import(/* @vite-ignore */ '/src/play/guide.ts');
    const plate = new Plate('sample');
    plate.set({ kind: 'hero', name: 'Example', label: 'Example', hp: 6, maxHp: 8,
      conditions: ['wound', 'muddle'], defence: { shield: 2, retaliate: 1 } }, false);
    document.body.append(plate.el);
    showTreasure([{ name: 'Example', rewards: ['Treasure 7 — 2 battle-goal ✓'] }]);
  });
  const tags = page.locator('.plate[data-figure="sample"] .plate-cond');
  await expect(tags).toHaveCount(4);
  await expect(tags.first()).toHaveAttribute('aria-label', 'shield 2');
  await expect(tags.nth(1)).toHaveAttribute('aria-label', 'retaliate 1');
  await expect(page.locator('#found-loot p')).toBeVisible();
  await page.locator('#found-loot summary').click();
  await expect(page.locator('#found-loot p')).toBeHidden();
  await page.locator('#found-loot summary').click();
  await expect(page.locator('#found-loot p')).toContainText('battle-goal');
});
