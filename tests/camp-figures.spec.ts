import { unzipSync } from 'fflate';
import { HERO_MODELS } from '../src/art/skin/figures';
import { expect, test, type Page } from '@playwright/test';

// The camp's figures from the owner's private model pack (needs the pack's route; without it the specs skip, and one
// checks that the stand-ins stay). Screenshots go to LIBREGLOOM_CAMP_SCREENSHOTS when it is set; nothing is committed.
const shots = process.env.LIBREGLOOM_CAMP_SCREENSHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
type FigureModule = { hasPackModel(id: string): Promise<boolean>; turntable(id: string, w?: number, h?: number): { el: HTMLElement } };
const CLASSES = ['bruiser', 'tinkerer', 'spellweaver', 'silent-knife', 'cragheart', 'mindthief', 'two-mini', 'demolitionist', 'hatchet', 'red-guard', 'voidwarden'];

async function hasPack(page: Page) {
  const res = await page.request.get('/private/gh2e-art/standees.zip');
  return res.ok() && /zip/.test(res.headers()['content-type'] ?? '');
}

test('classes with a model in the pack stand as that model; the others keep the stand-in', async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(!(await hasPack(page)), 'no private model pack');
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/camp.html');
  const has = await page.evaluate(async classes => {
    const m = await import(/* @vite-ignore */ '/src/camp/figure.ts') as FigureModule;
    return Object.fromEntries(await Promise.all(classes.map(async c => [c, await m.hasPackModel(c)])));
  }, CLASSES);
  const zip = await (await page.request.get('/private/gh2e-art/standees.zip')).body();
  const files = unzipSync(zip, { filter: entry => entry.name.endsWith('.glb') });
  for (const id of CLASSES) expect(has[id], id).toBe(Boolean(files['models/' + HERO_MODELS[id] + '.glb']));
  expect(errors).toEqual([]);
});

test('without the pack every class keeps its stand-in figure', async ({ page }) => {
  test.setTimeout(60_000);
  await page.route('**/private/gh2e-art/standees.zip', r => r.fulfill({ status: 404, body: '' }));
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/camp.html');
  const has = await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ '/src/camp/figure.ts') as FigureModule;
    return [await m.hasPackModel('bruiser'), await m.hasPackModel('hatchet')];
  });
  expect(has).toEqual([false, false]);
  expect(errors).toEqual([]);
});

// A contact sheet of every class a group may play, each on its own turntable, as the camp draws them.
test('@visual the models in the camp, one turntable per class', async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!(await hasPack(page)), 'no private model pack');
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/camp.html');
  await page.evaluate(async classes => {
    const m = await import(/* @vite-ignore */ '/src/camp/figure.ts') as FigureModule;
    const grid = document.createElement('div');
    grid.style.cssText = 'position:fixed;inset:0;background:#10141c;display:grid;grid-template-columns:repeat(6,1fr);gap:8px;padding:8px;z-index:99;color:#ccd;font:12px sans-serif';
    for (const c of classes) { const cell = document.createElement('div'); cell.append(c, m.turntable(c, 170, 230).el); grid.append(cell); }
    document.body.append(grid);
  }, CLASSES);
  await page.waitForTimeout(6000);
  await shot(page, 'figures-sheet');
  expect(errors).toEqual([]);
});
