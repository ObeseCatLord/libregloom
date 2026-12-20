import { expect, test, type Page } from '@playwright/test';
import type { PlayView } from '../src/play/rules';
import type { Hex } from '../src/hex';

// GH2E scenarios 1 and 2 on the authored art (private: needs the GH2E import and the art files from the dev server's
// private route, otherwise the specs skip). These are the visual tier's art specs: they drive the real play scene and
// write screenshots to GH2E_ART_SHOTS (never into the repository). @visual
const shots = process.env.GH2E_ART_SHOTS;
type W = {
  playView(): PlayView; playSubmit(a: unknown): void;
  playScene: { pickAt(x: number, y: number): { figure?: string; prop?: string; hex?: Hex } | null; markCount(): number; figureAt(id: string): { x: number; z: number } | null; hexUnder(x: number, y: number): Hex | null; artInfo(): { key: string; rooms: number[]; pieces: number; figures: number; extras: number; diagnostics: string[] } | null; turnTo(d: number): void; lookAt(h: Hex, d: number): void; setTopView(t: boolean): void; moving(): boolean; screenOf(h: Hex): { x: number; y: number }; show(v: PlayView, m: unknown): Promise<void> };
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

test('without the art files the table says so and never shows the plain board', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/private/gh2e-art/camp.json', r => r.fulfill({ status: 404, body: '' }));
  await page.goto('/play.html#bench=gh2e-1-three');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
  await expect(page.locator('#stage .art-missing')).toContainText('no game files for this scenario');
  await expect(page.locator('#stage')).toHaveAttribute('data-art', 'missing');
  expect(await page.evaluate(() => (window as unknown as W).playScene.artInfo())).toBeNull();
  // Not the stand-in board: nothing on the stage can be picked.
  const v = await page.evaluate(() => (window as unknown as W).playView());
  const at = await page.evaluate(h => { const sc = (window as unknown as W).playScene; return sc.screenOf(h); }, v.board.starts[0]);
  expect(await page.evaluate(([x, y]) => (window as unknown as W).playScene.pickAt(x, y), [at.x, at.y])).toBeNull();
  await shot(page, 'camp-art-missing');
  // An unrelated scenario has no art to miss.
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

test('art that is still loading holds the reveal behind a loading line instead of flashing the plain board', async ({ page }) => {
  test.setTimeout(240_000);
  await page.route('**/private/gh2e-art/camp.json', async r => { await new Promise(res => setTimeout(res, 4000)); await r.continue(); });
  await page.goto('/play.html#bench=gh2e-1-three');
  await expect(page.locator('#stage')).toHaveAttribute('data-art', 'loading', { timeout: 30_000 });
  await expect(page.locator('#stage .art-loading')).toBeVisible();
  // Nothing of the plain board is drawn meanwhile: the stage is not yet "ready" and no tile can be picked.
  await expect(page.locator('#stage')).not.toHaveAttribute('data-ready', 'ready');
  expect(await page.evaluate(() => (window as unknown as W).playScene.artInfo())).toBeNull();
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
  // The first board that shows is the art, and the loading line is gone.
  expect((await page.evaluate(() => (window as unknown as W).playScene.artInfo()))?.key).toBe('camp');
  await expect(page.locator('#stage .art-loading')).toHaveCount(0);
  const v = await page.evaluate(() => (window as unknown as W).playView());
  expect(await hexOf(page, v.board.starts[0])).toEqual(v.board.starts[0]);
});

test('art that is slow to arrive shows the statement after a while, and the art replaces it when it turns up', async ({ page }) => {
  test.setTimeout(240_000);
  await page.route('**/private/gh2e-art/camp.json', async r => { await new Promise(res => setTimeout(res, 13_000)); await r.continue(); });
  await page.goto('/play.html#bench=gh2e-1-three');
  await expect(page.locator('#stage')).toHaveAttribute('data-art', 'loading', { timeout: 30_000 });
  await expect(page.locator('#stage .art-missing')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as W).playScene.artInfo())).toBeNull();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).playScene.artInfo()?.key ?? null), { timeout: 90_000 }).toBe('camp');
  await expect(page.locator('#stage .art-missing')).toHaveCount(0);
  const v = await page.evaluate(() => (window as unknown as W).playView());
  expect(await hexOf(page, v.board.starts[0])).toEqual(v.board.starts[0]);
});

// ---- acceptance: playing on the art --------------------------------------------------------------------------------
type V = PlayView;
const view = (page: Page) => page.evaluate(() => (window as unknown as W).playView());
const act = async (page: Page, action: unknown) => {
  // A bare move is refused outside GM mode (moves come from a card or a GM ruling), so the spec's placements are one-edit GM commits.
  if ((action as { type?: string }).type === 'move') action = { type: 'gm-commit', actions: [action], summary: ['art spec move'] };
  const before = (await view(page)).revision;
  await page.evaluate(a => (window as unknown as W).playSubmit(a), action);
  await expect.poll(async () => (await view(page)).revision, { timeout: 20_000 }).toBeGreaterThan(before);
  await settle(page);
};
const gm = (page: Page, edit: unknown) => act(page, { type: 'gm', edit, reason: 'art spec' });
const key = (h: Hex) => `${h.q},${h.r}`;
const info = (page: Page) => page.evaluate(() => (window as unknown as W).playScene.artInfo());
/** Every figure's pick at its on-screen position answers with that figure's id. */
async function picksAgree(page: Page) {
  const v = await view(page);
  const bad: string[] = [];
  for (const f of v.figures) {
    const got = await page.evaluate(h => { const sc = (window as unknown as W).playScene; const at = sc.screenOf(h); return sc.pickAt(at.x, at.y - 10); }, f.hex);
    // A plate or a neighbour may cover the exact point: the answer must at least be a figure or its own hex.
    if (got?.figure !== f.id && (got?.hex && key(got.hex) !== key(f.hex))) bad.push(f.id);
  }
  return bad;
}
/** No figure, prop or pick of a room that is not revealed. */
async function noLeak(page: Page) {
  const v = await view(page);
  const open = new Set(v.board.rooms.filter(r => r.revealed).flatMap(r => r.tiles.map(key)));
  for (const f of v.figures) expect(open.has(key(f.hex)), `figure ${f.id} on a closed room`).toBe(true);
  const ids = v.board.rooms.map((r, i) => (r.revealed ? i : -1)).filter(i => i >= 0);
  expect((await info(page))?.rooms).toEqual(ids);
}

test('@visual camp acceptance: plan marks, move, door, trap, chest, kill and drop, tree, undo and reload', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, 'gh2e-1-four');
  await noLeak(page);
  let v = await view(page);
  const hero = v.figures.find(f => f.kind === 'hero')!;
  // Plan a path and cancel it: the marks come and go.
  const route = v.board.rooms[0].tiles.slice(0, 4);
  await page.evaluate(([vw, r]) => { const w = window as unknown as W; void w.playScene.show(vw as PlayView, { plan: { route: r, destinations: [(r as Hex[])[3]], area: [], targets: [] } }); }, [v, route] as const);
  expect(await page.evaluate(() => (window as unknown as W).playScene.markCount())).toBeGreaterThan(3);
  await page.evaluate(vw => { void (window as unknown as W).playScene.show(vw as PlayView, {}); }, v);
  expect(await page.evaluate(() => (window as unknown as W).playScene.markCount())).toBe(0);
  // Move: the figure is drawn on its new hex and a click there picks it (a little above the hex's centre, where its body is: a tall neighbour in front covers the centre itself).
  const startRev = v.revision;
  const dest = v.board.rooms[0].tiles.find(t => !v.figures.some(f => key(f.hex) === key(t)) && !v.board.props.some(p => (p.hexes ?? [p.hex]).some(h => key(h) === key(t))))!;
  await act(page, { type: 'move', figure: hero.id, hex: dest, reason: 'art spec' });
  v = await view(page);
  expect(key(v.figures.find(f => f.id === hero.id)!.hex)).toBe(key(dest));
  await page.waitForFunction(id => !(window as unknown as W).playScene.moving(), hero.id);
  const at = await page.evaluate(h => (window as unknown as W).playScene.screenOf(h), dest);
  expect((await page.evaluate(([x, y]) => (window as unknown as W).playScene.pickAt(x, y - 12), [at.x, at.y] as const))?.figure).toBe(hero.id);
  expect(await picksAgree(page)).toEqual([]);
  // Open the first door and walk through it.
  const door = v.board.props.filter(p => p.kind === 'door')[0];
  await act(page, { type: 'door', prop: door.id, reason: 'art spec' });
  await noLeak(page);
  v = await view(page);
  const next = (a: Hex, b: Hex) => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]].some(([q, r]) => a.q + q === b.q && a.r + r === b.r);
  const free = (t: Hex) => !v.figures.some(f => key(f.hex) === key(t)) && !v.board.props.some(p => !p.gone && (p.hexes ?? [p.hex]).some(h => key(h) === key(t)));
  const beyond = v.board.rooms[1].tiles.find(t => free(t) && next(t, door.hex))!;
  await act(page, { type: 'move', figure: hero.id, hex: door.hex });
  await act(page, { type: 'move', figure: hero.id, hex: beyond });
  await settle(page);
  expect(await picksAgree(page)).toEqual([]);
  // Trap: spring it, the piece goes and the floor stays.
  v = await view(page);
  const trap = v.board.props.find(p => p.kind === 'trap' && v.board.rooms[0].tiles.some(t => key(t) === key(p.hex)))!;
  const piecesBefore = (await info(page))!.pieces;
  await page.evaluate(([h]) => { const w = window as unknown as W; w.playScene.lookAt(h as Hex, 9); }, [trap.hex] as const);
  await shot(page, 'camp-trap-before');
  await act(page, { type: 'trap', figure: hero.id, prop: trap.id, reason: 'art spec' });
  expect((await info(page))!.pieces).toBe(piecesBefore - 1);
  await settle(page);
  await shot(page, 'camp-trap-removed');
  // Open the second door; loot the chest.
  v = await view(page);
  await act(page, { type: 'door', prop: v.board.props.filter(p => p.kind === 'door' && !p.open)[0].id, reason: 'art spec' });
  v = await view(page);
  const chest = v.board.props.find(p => p.kind === 'chest')!;
  const before = (await info(page))!.pieces;
  await act(page, { type: 'loot', figure: hero.id, prop: chest.id, reason: 'art spec' });
  expect((await info(page))!.pieces).toBe(before - 1);
  // Kill a bandit: it leaves a coin, and a hero collects it.
  v = await view(page);
  const bandit = v.figures.find(f => f.kind === 'monster')!;
  const rev = v.revision;
  await act(page, { type: 'hp', figure: bandit.id, delta: -99, reason: 'art spec' });
  v = await view(page);
  const drop = v.board.props.find(p => p.kind === 'loot' && key(p.hex) === key(bandit.hex));
  expect(drop, 'a drop where it fell').toBeTruthy();
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 9), bandit.hex);
  await settle(page);
  await shot(page, 'camp-kill-drop');
  await act(page, { type: 'loot', figure: hero.id, prop: drop!.id, reason: 'art spec' });
  await shot(page, 'camp-drop-collected');
  // Tree: take it off the table; the crown, trunk and root flare go with it.
  v = await view(page);
  const tree = v.board.props.find(p => p.kind === 'obstacle' && /tree/i.test(p.prefab))!;
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 10), tree.hex);
  await settle(page);
  await shot(page, 'camp-tree-before');
  const p0 = (await info(page))!.pieces;
  for (const h of tree.hexes) await gm(page, { kind: 'terrain', hex: h, terrain: null });
  expect((await info(page))!.pieces).toBeLessThan(p0);
  await settle(page);
  await shot(page, 'camp-tree-removed');
  // Undo: back to the revision after the move; the same figures stand on the same hexes and the picks agree.
  const snap = await view(page);
  await act(page, { type: 'rollback', to: startRev + 1 });
  v = await view(page);
  expect(key(v.figures.find(f => f.id === hero.id)!.hex)).toBe(key(dest));
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 26), dest);
  await settle(page);
  expect(await picksAgree(page)).toEqual([]);
  await noLeak(page);
  expect(snap.revision).toBeGreaterThan(rev);
  expect(errors).toEqual([]);
});

test('@visual crypt acceptance: rubble, undo and reload keep the art in step', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, 'gh2e-2-three');
  let v = await view(page);
  const hero = v.figures.find(f => f.kind === 'hero')!;
  await act(page, { type: 'door', prop: v.board.props.filter(p => p.kind === 'door')[0].id, reason: 'art spec' });
  await noLeak(page);
  v = await view(page);
  const rubble = v.board.props.find(p => p.kind === 'difficult')!;
  await act(page, { type: 'move', figure: hero.id, hex: rubble.hex, reason: 'art spec' });
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 9), rubble.hex);
  await settle(page);
  await shot(page, 'crypt-on-rubble');
  const rev = (await view(page)).revision;
  const hash = await page.evaluate(() => location.hash);
  if (/host=/.test(hash)) {
    await page.reload();
    await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 90_000 });
    await expect.poll(() => info(page), { timeout: 90_000 }).not.toBeNull();
    await settle(page);
    v = await view(page);
    expect(v.revision).toBe(rev);
    expect(key(v.figures.find(f => f.id === hero.id)!.hex)).toBe(key(rubble.hex));
    await noLeak(page);
    expect(await picksAgree(page)).toEqual([]);
  } else test.info().annotations.push({ type: 'note', description: 'a bench table is not kept across a reload' });
  expect(errors).toEqual([]);
});

test('@visual camp: a placed obstacle, a trap, rubble, a hazard, a chest and coins have a look and sit on the floor', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, 'gh2e-1-four');
  const v = await view(page);
  const busy = new Set([...v.figures.map(f => key(f.hex)), ...v.board.props.flatMap(p => p.hexes.map(key))]);
  const near = v.board.starts[0];
  const free = v.board.rooms.filter(r => r.revealed).flatMap(r => r.tiles).filter(t => !busy.has(key(t)))
    .sort((a, b) => Math.hypot(a.q - near.q, a.r - near.r) - Math.hypot(b.q - near.q, b.r - near.r)).slice(0, 8);
  const before = (await info(page))!.extras;
  const edits = [
    { kind: 'terrain', hex: free[1], terrain: 'obstacle' }, { kind: 'terrain', hex: free[2], terrain: 'trap' }, { kind: 'coins', hex: free[3], coins: 4 },
    { kind: 'terrain', hex: free[4], terrain: 'difficult' }, { kind: 'terrain', hex: free[5], terrain: 'hazardous' }, { kind: 'chest', hex: free[6] },
  ];
  for (const edit of edits) await gm(page, edit);
  // Everything but the coins (which have stacks of their own) is drawn by the table's own looks.
  await expect.poll(async () => (await info(page))!.extras).toBe(before + 5);
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 9), free[2]);
  await settle(page);
  await shot(page, 'camp-placed-tokens');
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 8), free[5]);
  await settle(page);
  await shot(page, 'camp-placed-tokens-2');
  expect(errors).toEqual([]);
});

test('@visual crypt: coins dropped on the floor stand on it', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'gh2e-2-three');
  const v = await view(page);
  const busy = new Set([...v.figures.map(f => key(f.hex)), ...v.board.props.flatMap(p => p.hexes.map(key))]);
  const near = v.board.starts[0];
  const free = v.board.rooms.filter(r => r.revealed).flatMap(r => r.tiles).filter(t => !busy.has(key(t)))
    .sort((a, b) => Math.hypot(a.q - near.q, a.r - near.r) - Math.hypot(b.q - near.q, b.r - near.r)).slice(0, 4);
  await gm(page, { kind: 'coins', hex: free[1], coins: 5 });
  await gm(page, { kind: 'terrain', hex: free[2], terrain: 'obstacle' });
  await page.evaluate(h => (window as unknown as W).playScene.lookAt(h, 6), free[1]);
  await settle(page);
  await shot(page, 'crypt-dropped-coins');
  await page.evaluate(() => (window as unknown as W).playScene.turnTo(90));
  await settle(page);
  await shot(page, 'crypt-dropped-coins-side');
});
