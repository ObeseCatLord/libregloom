import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { readCampaign, writeCampaign } from '../src/content/campaign-archive';
import { saltVault } from '../src/content/pack';

test('campaign archives preserve authored content and reject paths outside the pack', () => {
  const sample = { title: 'Workshop', encounters: [saltVault], models: [], assets: {} };
  expect(readCampaign(writeCampaign(sample))).toEqual(sample);
  const invalid = zipSync({ '../manifest.json': strToU8('{}') });
  expect(() => readCampaign(invalid)).toThrow('archive entry');
});

test('audition loads CC0 swatches, dense layout and a downloaded campaign pack', async ({ page }) => {
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('link', { name: 'Asset audition' }).click();
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-ready', 'ready', { timeout: 15_000 });
  if (process.env.LIBREGLOOM_AUDITION_SCREENSHOT) {
    await page.screenshot({ path: process.env.LIBREGLOOM_AUDITION_SCREENSHOT });
  }
  for (const [label, value] of [['Hero', 'kenney-human'], ['Enemy', 'kenney-orc'], ['Environment', 'kenney-gate']]) {
    await page.getByRole('combobox', { name: label, exact: true }).selectOption(value);
    await expect(stage).toHaveAttribute('data-ready', 'ready');
  }
  await page.getByRole('combobox', { name: 'Table size' }).selectOption('dense');
  await expect(page.locator('#board-caption')).toContainText('6 rooms · 204 hexes · 28 enemies');
  await expect(stage).toHaveAttribute('data-ready', 'ready', { timeout: 15_000 });
  await page.getByText('Figures · 32', { exact: true }).click();
  await expect(page.locator('#audition-roster li')).toHaveCount(32);
  await expect(page.getByText('Card catalog · 10')).toBeVisible();
  if (process.env.LIBREGLOOM_DENSE_SCREENSHOT) {
    await page.screenshot({ path: process.env.LIBREGLOOM_DENSE_SCREENSHOT });
  }
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download sample pack' }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('salt-vault.lgcampaign');
  await page.getByLabel('Open a pack').setInputFiles((await download.path())!);
  await expect(page.locator('#pack-status')).toContainText('Salt Vault sample');
  await expect(page.getByRole('combobox', { name: 'Environment' })).toHaveValue('pack-0');
  await expect(stage).toHaveAttribute('data-ready', 'ready');
  await expect(page.locator('#board-caption')).toContainText('The Salt Vault');
  expect(errors).toEqual([]);
});
