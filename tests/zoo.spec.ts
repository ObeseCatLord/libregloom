import { expect, test, type Page } from '@playwright/test';
import { zooFixtures } from '../src/content/zoo/fixtures';
import { fromFixture, parseMap, toFixture } from '../src/debug/fixture';
import { area, forced, lineOfSight, playSandbox, reachable, turnOrder, visibleFigure, type Sandbox, type SandboxAction } from '../src/debug/sandbox';
import { zooDeck } from '../src/debug/zoo';
import { replay, viewFor, type Journal } from '../src/session';

const fixture = (id: string) => structuredClone(zooFixtures.find(f => f.id === id)!);
const load = (id: string) => fromFixture(fixture(id), zooDeck);
const gm = (s: Sandbox) => playSandbox(s, 0, { type: 'sandbox-gm', on: true }, 'GM');
const act = (s: Sandbox, seat: number, edit: Extract<SandboxAction, { type: 'sandbox-edit' }>['edit']) =>
  playSandbox(s, seat, { type: 'sandbox-edit', edit }, `Seat ${seat + 1}`);
const who = (s: Sandbox, id: string) => s.figures.find(f => f.id === id)!;

test('every zoo fixture parses, is original and round-trips through save', () => {
  expect(zooFixtures.length).toBeGreaterThanOrEqual(15);
  expect(new Set(zooFixtures.map(f => f.id)).size).toBe(zooFixtures.length);
  for (const f of zooFixtures) {
    const s = fromFixture(structuredClone(f), zooDeck);
    expect(f.look.length, f.id).toBeGreaterThan(20);
    expect(s.figures.length, f.id).toBeGreaterThan(0);
    const again = fromFixture(toFixture(s, f.id, f.title), zooDeck);
    expect(again.figures.map(x => [x.id, x.hex, x.hp, x.conditions]), f.id).toEqual(s.figures.map(x => [x.id, x.hex, x.hp, x.conditions]));
    expect(again.tiles.length, f.id).toBe(s.tiles.length);
  }
  const dense = load('dense-p90');
  expect(dense.tiles.length).toBe(200);
  expect(dense.figures.filter(f => f.kind === 'monster').length).toBeGreaterThanOrEqual(24);
  expect(() => parseMap(['. . x'])).toThrow();
});

test('sandbox rule helpers: push into a trap, jump, line of sight, AoE, ties', () => {
  let s = gm(load('push-into-trap'));
  const pushes = forced(s, 'hound-1', who(s, 'rope').hex, 2, 'push');
  const trap = [...pushes.values()].find(r => r.notes.some(n => /trap/i.test(n)));
  expect(trap, 'a push path ends in the trap').toBeTruthy();
  s = act(s, 0, { kind: 'move', figure: 'hound-1', hex: trap!.path.at(-1)!, how: 'push', by: 'rope', path: trap!.path });
  expect(who(s, 'hound-1').hp).toBeLessThan(load('push-into-trap').figures.find(f => f.id === 'hound-1')!.hp);
  expect(s.last).toMatch(/trap/i);

  const jump = load('jump-over-obstacles');
  const hero = jump.figures.find(f => f.kind === 'hero')!;
  expect(reachable(jump, hero.id, 3, 'jump').size).toBeGreaterThan(reachable(jump, hero.id, 3, 'move').size);

  const los = load('line-of-sight');
  const scribe = los.figures.find(f => f.id === 'scribe')!;
  const sight = los.figures.filter(f => f.kind === 'monster').map(f => lineOfSight(los, scribe.hex, f.hex).clear);
  expect(sight).toContain(true);
  expect(sight).toContain(false);

  const wedge = area({ hexes: [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 2, r: -1 }], melee: true }, { q: 0, r: 0 }, { q: 0, r: 0 }, 0);
  expect(wedge).toHaveLength(3);
  expect(area({ hexes: [{ q: 1, r: 0 }], melee: true }, { q: 0, r: 0 }, { q: 0, r: 0 }, 3)).toEqual([{ q: -1, r: 0 }]);

  const ties = turnOrder(load('initiative-ties'));
  expect(ties.some(t => t.tie)).toBe(true);
});

test('attacks apply shield, retaliate, poison and elements; long rest loses a card', () => {
  let s = load('shield-and-retaliate');
  const attacker = s.figures.find(f => f.kind === 'hero' && f.seat === 0)!;
  const target = s.figures.find(f => f.kind === 'monster' && (f.shield ?? 0) > 0)!;
  const before = { target: target.hp, attacker: attacker.hp };
  s = act(s, 0, { kind: 'attack', attacker: attacker.id, targets: [target.id], value: 3 });
  expect(who(s, target.id).hp).toBe(Math.max(0, before.target - Math.max(0, 3 - target.shield!)));
  if (target.retaliate) expect(who(s, attacker.id).hp).toBe(before.attacker - target.retaliate);

  let e = load('elements');
  expect(e.elements.air).toBe('inert');
  const scribe = e.figures.find(f => f.id === 'scribe')!;
  const foe = e.figures.find(f => f.kind === 'monster')!;
  e = act(e, 1, { kind: 'attack', attacker: scribe.id, targets: [foe.id], value: 1, infuse: ['air'] });
  expect(e.elements.air).toBe('strong');
  e = act(gm(e), 1, { kind: 'end-round' });
  expect([e.elements.air, e.elements.fire, e.elements.ice]).toEqual(['waning', 'waning', 'inert']);

  let r = load('long-rest');
  const hero = r.figures.find(f => f.kind === 'hero' && r.zones[f.id]?.discard.length >= 2)!;
  const seat = hero.seat!;
  const lose = r.zones[hero.id].discard[0];
  const discard = r.zones[hero.id].discard.length;
  r = act(r, seat, { kind: 'long-rest', hero: hero.id, lose });
  expect(r.zones[hero.id].lost).toContain(lose);
  expect(r.zones[hero.id].discard).toHaveLength(0);
  expect(r.zones[hero.id].hand.length).toBeGreaterThanOrEqual(discard - 1);

  const blocked = load('push-into-trap');
  expect(() => act(blocked, 1, { kind: 'hp', figure: 'hound-1', hp: 1 })).toThrow();
});

test('sandbox journals replay into the shared game log', () => {
  const journal: Journal = { seed: 1, mode: 'sandbox', fixture: fixture('conditions-gallery'), commands: [
    { id: 'a', revision: 0, seat: 0, action: { type: 'sandbox-gm', on: true } },
    { id: 'b', revision: 1, seat: 0, action: { type: 'sandbox-edit', edit: { kind: 'hp', figure: 'rope', hp: 3 }, reason: 'testing' } },
  ] };
  const view = viewFor(replay(journal), 1);
  expect(view.sandbox!.figures.find(f => f.id === 'rope')!.hp).toBe(3);
  expect(view.log!.map(l => l.text)).toEqual([
    `Loaded ${fixture('conditions-gallery').title}.`, expect.stringMatching(/GM mode on/i), expect.stringMatching(/^GM: .*3.*Reason: testing/),
  ]);
});

async function open(page: Page, name: string) {
  await page.goto(`/?fixture=${name}`);
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready');
  await expect(page.locator('#stage canvas')).toBeVisible();
}

for (const f of zooFixtures) {
  test(`fixture ${f.id} renders`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page, `zoo/${f.id}`);
    await expect(page.locator('#zoo-title')).toHaveText(f.title);
    await expect(page.locator('#zoo-look')).toHaveText(f.look);
    const s = load(f.id);
    const visible = s.figures.filter(x => visibleFigure(s, x)).length;
    await expect.poll(() => page.locator('.zoo-label').count()).toBe(visible);
    await expect(page.getByRole('list', { name: 'Initiative order' }).locator('li').first()).toBeVisible();
    await expect(page.locator('#game-log li')).toHaveCount(1);
    if (f.focus?.tool) await expect(page.locator('#zoo-preview')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('a GM edit survives reload, appears in the log and can be rolled back', async ({ page }) => {
  await open(page, 'zoo/conditions-gallery');
  const hpUp = page.getByRole('button', { name: /HP up$/ });
  await page.locator('.zoo-label').first().click();
  await expect(hpUp).toBeDisabled();
  await page.getByLabel('GM mode').check();
  await expect(page.locator('body')).toHaveClass(/gm-on/);
  const name = (await page.locator('#zoo-inspector h2').textContent())!;
  const hp = (await page.locator('.zoo-hp').textContent())!;
  await page.getByRole('button', { name: `${name} HP down` }).click();
  await expect(page.locator('.zoo-hp')).not.toHaveText(hp);
  await page.getByRole('group', { name: 'Conditions' }).getByRole('button', { name: 'muddle' }).click();
  await expect(page.locator('#game-log')).toContainText(`GM: `);
  await expect(page.locator('#game-log')).toContainText('muddle');
  const after = (await page.locator('.zoo-hp').textContent())!;
  await page.reload();
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready');
  await expect(page.locator('body')).toHaveClass(/gm-on/);
  await expect(page.locator('#game-log li')).toHaveCount(4);
  await expect(page.locator('#game-log')).toContainText('muddle');
  await page.locator('.zoo-label', { hasText: name.split(' ').at(-1)! }).first().click();
  await expect(page.locator('.zoo-hp')).toHaveText(after);
  await page.locator('#game-log li').nth(1).getByRole('button').click();
  await page.getByRole('button', { name: 'Restore table' }).click();
  await expect(page.locator('.zoo-hp')).toHaveText(hp);
  await expect(page.locator('#game-log')).toContainText('Host restored revision 1.');
});

test('previews confirm through the journal: push into trap, save as a fixture', async ({ page }) => {
  await open(page, 'zoo/push-into-trap');
  const preview = page.locator('#zoo-preview');
  await expect(preview).toContainText('Push');
  const trapHex = await page.evaluate(() => {
    const s = (window as unknown as { zooState: () => Sandbox }).zooState();
    return s.tiles.find(t => t.terrain === 'trap')!;
  });
  const point = await page.evaluate(hex => (window as unknown as { zooPoint: (h: unknown) => { x: number; y: number } }).zooPoint(hex), trapHex);
  if (!(await preview.textContent())!.includes('possible end')) {
    // The focus did not pick the victim; choose the hound first.
    await page.locator('.zoo-label', { hasText: 'Hound 1' }).click();
  }
  await page.mouse.click(point.x, point.y);
  await expect(preview).toContainText(/trap/i);
  await page.getByRole('button', { name: 'Confirm push' }).click();
  await expect(page.locator('#game-log')).toContainText(/trap/i);
  await page.getByText('Save as fixture').click();
  await page.locator('#zoo-save-name').fill('after-trap');
  await page.getByRole('button', { name: 'Save in this browser' }).click();
  await expect(page.locator('#zoo-saved')).toContainText('local/after-trap');
  await open(page, 'local/after-trap');
  await expect(page.locator('#game-log li')).toHaveCount(1);
  const hound = await page.evaluate(() => (window as unknown as { zooState: () => Sandbox }).zooState().figures.find(f => f.id === 'hound-1'));
  expect(hound?.hex).toEqual({ q: trapHex.q, r: trapHex.r });
});

test('the zoo index links every fixture', async ({ page }) => {
  await page.goto('/zoo.html');
  for (const f of zooFixtures) await expect(page.getByRole('link', { name: f.title, exact: true })).toHaveAttribute('href', `./?fixture=zoo/${f.id}`);
});
