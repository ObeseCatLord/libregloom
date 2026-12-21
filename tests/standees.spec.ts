import { expect, test } from '@playwright/test';

test('standee review uses registered views and mirrors the three opposite angles', async ({ page }) => {
  await page.goto('/tools/standees.html');
  const choices = await page.locator('#unit option').evaluateAll(options => options.map(o => (o as HTMLOptionElement).value));
  expect(choices).toEqual(expect.arrayContaining(['Cultist', 'Earth', 'Night', 'Frost']));
  const canvas = page.locator('#view canvas');
  for (const id of choices) {
    await page.selectOption('#unit', id);
    await expect(canvas).toBeVisible();
    expect(await canvas.evaluate(c => (c as HTMLCanvasElement).height)).toBe(140);
  }
  await page.getByRole('button', { name: 'Right', exact: true }).click();
  const right = await canvas.evaluate(c => (c as HTMLCanvasElement).toDataURL());
  await page.getByRole('button', { name: 'Left', exact: true }).click();
  expect(await canvas.evaluate(c => (c as HTMLCanvasElement).toDataURL())).toBe(right);
  expect(await canvas.evaluate(c => c.style.transform)).toBe('scaleX(-1)');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#heading')).toHaveText('Front left');
});
