import { expect, test, type Page } from '@playwright/test';
import type { PlayView } from '../src/play/rules';
import type { Hex } from '../src/hex';

// GH2E scenarios 1 and 2 on the authored art (private: needs the GH2E import and the art files from the dev server's
// private route, otherwise the specs skip). These are the visual tier's art specs: they drive the real play scene and
// write screenshots to GH2E_ART_SHOTS (never into the repository). @visual
const shots = process.env.GH2E_ART_SHOTS;
type W = {
  playView(): PlayView; playSubmit(a: unknown): void;
  playScene: { hexUnder(x: number, y: number): Hex | null; artInfo(): { key: string; rooms: number[]; pieces: number; figures: number; diagnostics: string[] } | null; turnTo(d: number): void; lookAt(h: Hex, d: number): void; setTopView(t: boolean): void; moving(): boolean; screenOf(h: Hex): { x: number; y: number }; show(v: PlayView, m: unknown): Promise<void> };
};
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

test.beforeEach(async ({ request }) => {
  const sc = await request.get('/private/gh2e/scenarios/1.json');
  test.skip(!sc.ok() || (await sc.json()).layout !== 'book', 'no private GH2E import with authored maps');
  test.skip(!(await request.get('/private/gh2e-art/camp.json')).ok(), 'no private GH2E art');
});

async function open(page: Page, state: string) {
  await page.goto(`/play.html#bench=${state}`);
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.key ?? null), { timeout: 90_000 }).not.toBeNull();
  await settle(page);
}
const settle = async (page: Page) => { await page.waitForFunction(() => !(window as unknown as W).playScene.moving()); await page.waitForTimeout(700); };
const gmDoor = (page: Page, which: number) => page.evaluate(n => {
  const w = window as unknown as W;
  const door = w.playView().board.props.filter(p => p.kind === 'door')[n];
  w.playSubmit({ type: 'gm', edit: { kind: 'door', hex: door.hex, open: true }, reason: 'screenshot' });
}, which);
const turns = async (page: Page, name: string, angles = [0, 90, 180, 270]) => {
  for (const a of angles) { await page.evaluate(d => (window as unknown as W).playScene.turnTo(d), a); await settle(page); await shot(page, `${name}-turn${a}`); }
};

test('@visual camp: the start room, the first door and four angles', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, 'gh2e-1-four');
  const info = await page.evaluate(() => (window as unknown as W).playScene.artInfo());
  expect(info?.key).toBe('camp');
  expect(info?.rooms).toEqual([0]);
  await shot(page, 'camp-start');
  await turns(page, 'camp-start');
  await gmDoor(page, 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.rooms)).toEqual([0, 1]);
  await settle(page);
  await shot(page, 'camp-door');
  await page.evaluate(() => { const w = window as unknown as W; w.playScene.lookAt(w.playView().board.props.filter(p => p.kind === 'door')[0].hex, 15); });
  await settle(page);
  await shot(page, 'camp-door-close');
  expect(errors).toEqual([]);
});

test('@visual crypt: one wing open, the other hidden, from four angles', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, 'gh2e-2-three');
  expect((await page.evaluate(() => (window as unknown as W).playScene.artInfo()))?.key).toBe('crypt');
  await shot(page, 'crypt-start');
  await gmDoor(page, 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.rooms)).toEqual([0, 1]);
  await settle(page);
  await shot(page, 'crypt-one-wing');
  await turns(page, 'crypt-one-wing');
  expect(errors).toEqual([]);
});

const hexOf = (page: Page, hex: Hex) => page.evaluate(h => {
  const sc = (window as unknown as W).playScene, at = sc.screenOf(h);
  return sc.hexUnder(at.x, at.y);
}, hex);

test('@visual crypt: both orders, no hidden wing in any picking or view, top view and back', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, 'gh2e-2-three');
  const hexes = await page.evaluate(() => { const v = (window as unknown as W).playView(); return v.board.rooms.map(r => ({ revealed: r.revealed, tiles: r.tiles })); });
  // Frost wing first (door 2), then the earth wing.
  await gmDoor(page, 1);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.rooms)).toEqual([0, 2]);
  await settle(page);
  await shot(page, 'crypt-frost-first');
  await turns(page, 'crypt-frost-first', [45, 225]);
  const hidden = hexes[1].tiles[Math.floor(hexes[1].tiles.length / 2)];
  const shown = hexes[0].tiles[3];
  expect(await hexOf(page, shown)).toEqual(shown);
  // The hidden wing's hex, projected anywhere on screen, is never answered as a floor hex of its own.
  const got = await hexOf(page, hidden);
  expect(got === null || JSON.stringify(got) !== JSON.stringify(hidden)).toBe(true);
  await gmDoor(page, 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.rooms)).toEqual([0, 1, 2]);
  await settle(page);
  await page.evaluate(() => (window as unknown as W).playScene.setTopView(true));
  await settle(page);
  await shot(page, 'crypt-top');
  await page.evaluate(() => (window as unknown as W).playScene.setTopView(false));
  await settle(page);
  expect(await hexOf(page, hidden)).toEqual(hidden);
  // A mixed party (standees, models and the heroes) with targeting marks over it.
  await page.evaluate(() => {
    const w = window as unknown as W, v = w.playView();
    const mon = v.figures.filter(f => f.kind === 'monster');
    const hero = v.figures.find(f => f.kind === 'hero')!;
    const t = mon.slice(0, 3);
    w.playScene.lookAt(v.board.rooms[0].tiles[20], 21);
    void w.playScene.show(v, { actor: hero.id, reach: v.board.rooms[0].tiles.slice(0, 8),
      plan: { targets: t.map(f => f.id), route: v.board.rooms[0].tiles.slice(8, 12), destinations: v.board.rooms[0].tiles.slice(12, 14), area: v.board.rooms[0].tiles.slice(20, 23) } });
  });
  await settle(page);
  await shot(page, 'crypt-party-marks');
  expect(errors).toEqual([]);
});

test('without the art files the plain board plays; the model pack is optional', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/private/gh2e-art/camp.json', r => r.fulfill({ status: 404, body: '' }));
  await page.goto('/play.html#bench=gh2e-1-three');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => (window as unknown as W).playScene.artInfo())).toBeNull();
  const v = await page.evaluate(() => (window as unknown as W).playView());
  expect(await hexOf(page, v.board.starts[0])).toEqual(v.board.starts[0]);
  await shot(page, 'camp-plain');
  // An unrelated scenario: no art, no diagnostics.
  await page.goto('/play.html');
  expect(errors).toEqual([]);
});

test('without the model pack the heroes keep their usual figures and the board still has the art', async ({ page }) => {
  test.setTimeout(240_000);
  await page.route('**/private/gh2e-art/standees.zip', r => r.fulfill({ status: 404, body: '' }));
  await open(page, 'gh2e-2-three');
  const info = await page.evaluate(() => (window as unknown as W).playScene.artInfo());
  expect(info?.key).toBe('crypt');
  expect(info?.figures).toBeGreaterThan(0);
  await shot(page, 'crypt-no-pack');
});

test('art that arrives late replaces the plain board without losing the table', async ({ page }) => {
  test.setTimeout(240_000);
  await page.route('**/private/gh2e-art/camp.json', async r => { await new Promise(res => setTimeout(res, 6000)); await r.continue(); });
  await page.goto('/play.html#bench=gh2e-1-three');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
  expect(await page.evaluate(() => (window as unknown as W).playScene.artInfo())).toBeNull();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.key ?? null), { timeout: 90_000 }).toBe('camp');
  const v = await page.evaluate(() => (window as unknown as W).playView());
  expect(await hexOf(page, v.board.starts[0])).toEqual(v.board.starts[0]);
});
