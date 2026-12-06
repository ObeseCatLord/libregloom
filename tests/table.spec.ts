import { expect, test } from '@playwright/test';
import { hexToWorld, room, worldToHex } from '../src/hex';

test('tile centers and interior offsets round-trip across the room', () => {
  for (const hex of room) {
    const { x, z } = hexToWorld(hex);
    for (const dx of [-.5, 0, .5]) {
      for (const dz of [-.4, 0, .4]) expect(worldToHex(x + dx, z + dz)).toEqual(hex);
    }
  }
});

test('pick, move, orbit, zoom and reset the rendered board', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  const status = page.locator('#selection');
  const point = (q: number, r: number) => page.evaluate(
    hex => (window as unknown as { boardPoint(hex: {q: number; r: number}): {x: number; y: number} }).boardPoint(hex), { q, r },
  );
  const pick = async (q: number, r: number) => {
    const { x, y } = await point(q, r);
    await page.mouse.click(x, y);
  };
  await pick(0, 0);
  await expect(status).toHaveText('(0, 0) · Empty');
  await pick(1, 0);
  await expect(status).toHaveText('(1, 0) · Empty');
  const warden = page.getByRole('button', { name: 'Salt Warden' });
  await warden.click();
  await expect(status).toHaveText('(-2, 1) · Salt Warden');
  await pick(0, 0);
  await expect(status).toHaveText('(0, 0) · Salt Warden');
  const initial = await point(2, 0);
  const distanceFromInitial = async () => {
    const current = await point(2, 0);
    return Math.hypot(current.x - initial.x, current.y - initial.y);
  };
  await page.getByRole('button', { name: 'Orbit left' }).click();
  expect(await distanceFromInitial()).toBeGreaterThan(2);
  await page.getByRole('button', { name: 'Orbit right' }).click();
  expect(await distanceFromInitial()).toBeLessThan(.1);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect(await distanceFromInitial()).toBeGreaterThan(2);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  expect(await distanceFromInitial()).toBeLessThan(.1);
  await page.mouse.move(615, 530);
  await page.mouse.down();
  await page.mouse.move(670, 550, { steps: 4 });
  await page.mouse.up();
  expect(await distanceFromInitial()).toBeGreaterThan(2);
  const beforeScroll = await point(2, 0);
  await page.mouse.wheel(0, -160);
  await expect.poll(() => point(2, 0)).not.toEqual(beforeScroll);
  await page.getByRole('button', { name: 'Reset table' }).click();
  await expect(status).toHaveText('Choose a hex on the table.');
  expect(await distanceFromInitial()).toBeLessThan(.1);
  await warden.click();
  await expect(status).toHaveText('(-2, 1) · Salt Warden');
  await pick(-1, 1);
  await expect(status).toHaveText('(-1, 1) · Salt Warden');
  if (process.env.LIBREGLOOM_SCREENSHOT) {
    await page.screenshot({ path: process.env.LIBREGLOOM_SCREENSHOT });
  }
  expect(errors).toEqual([]);
});
