// Builds scenario layouts and story data from a scenario-tracker export.
//
//   npm run import-site -- --edition gh2e --site ~/.cache/libregloom/site/gh2e
//
// The export (made from your own campaign on the tracker site) holds, per
// scenario, the map state the site's play view uses: map tiles and overlays
// placed by axial hex and rotation, doors joining two tiles, start hexes and
// monsters with their placement for 2/3/4 characters; plus the scenario infos
// (sections with their tiles, goal, special rules, book pages, narration
// links) and the image infos giving every tile's and overlay's hexes.
//
// Writes ~/.cache/libregloom/tts/<edition>/layouts.json (merged by
// npm run import-ghs in place of other layouts) and site-story.json.
// Private cache: never commit or share it.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Hex } from '../src/hex';
import type { Placement } from '../src/import/digital';
import type { LayoutRoom, ScenarioLayout } from '../src/import/tts';

const argv = process.argv.slice(2);
const arg = (name: string, fallback: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const edition = arg('edition', 'gh2e');
const site = resolve(arg('site', `~/.cache/libregloom/site/${edition}`).replace(/^~(?=\/)/, homedir()));
const ghsData = join(homedir(), '.cache/libregloom/src/ghs/data', edition);
const out = join(homedir(), '.cache/libregloom/tts', edition);
/** Output file name: layouts.json replaces other layouts; use another name to compare first. */
const outName = arg('out-name', 'layouts.json');

interface Item { tile1: string; tile2: string; q: number; r: number; hex_rotate: number; variants: string[] | null; info_id: number; map_item_kind: number; misc?: string }
interface MapState { tiles: Item[]; doors: Item[]; start: Item[]; overlays: Item[]; tokens: Item[]; monsters: Item[]; revealed_tiles?: string[] }
interface Section { section_index: number; label: string; tiles?: string[]; special_rules?: unknown; pages?: unknown; forteller?: unknown }
interface Page { book_id: number; page_path: string; hide?: { label: string }[] }
interface Info { info_id: number; name: string; object_code: string; goal?: string; sections?: Section[]; tiles?: string[]; special_rules?: unknown; conclusion?: unknown; forteller?: unknown; pages?: Page[] }
interface ImageInfo { info_id: number; name: string; object_code?: string; hexes?: Hex[]; map_item_kind?: number }

const infos = new Map<number, Info>(Object.values(JSON.parse(readFileSync(join(site, 'infos.json'), 'utf8')) as Record<string, Info>).map(i => [i.info_id, i]));
const images = new Map<number, ImageInfo>((JSON.parse(readFileSync(join(site, 'images.json'), 'utf8')) as ImageInfo[]).map(i => [i.info_id, i]));
const tileByCode = new Map<string, ImageInfo>([...images.values()].filter(i => i.object_code).map(i => [String(i.object_code), i]));

/** Rotates an axial hex by k sixth-turns; `dir` is +1 or -1 (which way the site turns, checked below). */
function rotate(h: Hex, k: number, dir: number): Hex {
  let { q, r } = h; const turns = (((k * dir) % 6) + 6) % 6;
  for (let n = 0; n < turns; n++) { const s = -q - r; [q, r] = [-r, -s]; }
  return { q, r };
}
const key = (h: Hex) => `${h.q},${h.r}`;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const place = (p: string | undefined): Placement => (p === 'elite' ? 'elite' : p === 'normal' || p === 'boss' ? 'normal' : null);
/** Hexes an item covers: its image's hexes turned by its rotation and moved to its anchor. */
function hexesOf(it: Item, dir: number): Hex[] {
  const shape = images.get(it.info_id)?.hexes;
  if (!shape?.length) return [{ q: it.q, r: it.r }];
  return shape.map(h => { const t = rotate(h, it.hex_rotate, dir); return { q: t.q + it.q, r: t.r + it.r }; });
}
const KIND: Record<number, string> = { 4: 'plate', 9: 'difficult', 10: 'hazard', 11: 'icy', 12: 'obstacle', 13: 'trap', 14: 'chest', 19: 'loot', 21: 'difficult', 6: 'obstacle', 15: 'token', 20: 'token', 23: 'prop', 5: 'prop' };
const FLOOR_KINDS = new Set([3, 4, 5, 8, 9, 10, 11, 13, 14, 15, 19, 20, 21, 23]);

const maps = readdirSync(join(site, 'maps')).filter(f => f.endsWith('.json')).map(f => ({ id: Number(f.replace('.json', '')), data: JSON.parse(readFileSync(join(site, 'maps', f), 'utf8')) as { map_state: MapState } }));

// Which way does the site turn tiles? The right direction puts every placed item on a tile hex.
function score(dir: number) {
  let on = 0; let total = 0;
  for (const { data } of maps) {
    const ms = data.map_state; const floor = new Set<string>();
    for (const t of ms.tiles ?? []) for (const h of hexesOf(t, dir)) floor.add(key(h));
    for (const it of [...(ms.monsters ?? []), ...(ms.start ?? [])]) { total++; if (floor.has(key(it))) on++; }
  }
  return { on, total };
}
const plus = score(1); const minus = score(-1);
const DIR = plus.on >= minus.on ? 1 : -1;
console.log(`rotation check: +1 puts ${plus.on}/${plus.total} monsters and starts on tiles, -1 puts ${minus.on}/${minus.total}; using ${DIR}`);

// Secretariat's rooms: which room number each section adds, to keep room IDs and section rules aligned.
function ghsRooms(code: string) {
  const files = existsSync(join(ghsData, 'scenarios')) ? readdirSync(join(ghsData, 'scenarios')) : [];
  const doc = files.map(f => JSON.parse(readFileSync(join(ghsData, 'scenarios', f), 'utf8')) as Record<string, unknown>).find(d => String(d.index) === code && !d.solo);
  const initial = ((doc?.rooms ?? []) as { roomNumber: number; initial?: boolean }[]).map(r => String(r.roomNumber));
  const bySection = new Map<string, string[]>();
  if (doc) for (const f of readdirSync(join(ghsData, 'sections'))) {
    const s = JSON.parse(readFileSync(join(ghsData, 'sections', f), 'utf8')) as Record<string, unknown>;
    if (String(s.parent ?? '') !== code) continue;
    bySection.set(String(s.index), ((s.rooms ?? []) as { roomNumber: number }[]).map(r => String(r.roomNumber)));
  }
  return { initial, bySection };
}

const problems: string[] = [];
const layouts: Record<string, ScenarioLayout> = {};
const story: Record<string, unknown> = {};
for (const { id, data } of maps) {
  const info = infos.get(id);
  if (!info) { problems.push(`map ${id}: no scenario info`); continue; }
  const code = String(info.object_code);
  const ms = data.map_state;
  const sections = (info.sections ?? []).filter(s => s.tiles?.length);
  const ghs = ghsRooms(code);
  // Room per section: Secretariat's number where it has one.
  const roomOfSection = new Map<number, string>();
  let extra = 0;
  sections.forEach((s, k) => {
    const n = k === 0 ? ghs.initial[0] : ghs.bySection.get(s.label)?.[0];
    roomOfSection.set(s.section_index, n ?? `x${++extra}`);
  });
  const sectionOfTile = new Map<string, Section>();
  for (const s of sections) for (const t of s.tiles ?? []) if (!sectionOfTile.has(t)) sectionOfTile.set(t, s);
  const roomOfTile = (t: string) => { const s = sectionOfTile.get(t); return s ? roomOfSection.get(s.section_index)! : roomOfSection.get(sections[0]?.section_index ?? 0) ?? '1'; };
  const rooms = new Map<string, LayoutRoom>();
  const room = (n: string) => {
    if (!rooms.has(n)) rooms.set(n, { number: n, floor: [], walls: [], monsters: [], props: [], objectives: [], start: [], tiles: [] });
    return rooms.get(n)!;
  };
  const addFloor = (r: LayoutRoom, hexes: Hex[]) => { for (const h of hexes) if (!r.floor.some(f => key(f) === key(h))) r.floor.push(h); };
  for (const t of ms.tiles ?? []) {
    const r = room(roomOfTile(t.tile1));
    r.tiles.push(t.tile1.replace(/^[a-z0-9]+-/, ''));
    addFloor(r, hexesOf(t, DIR));
  }
  const doors: ScenarioLayout['doors'] = [];
  for (const d of ms.doors ?? []) {
    const hexes = hexesOf(d, DIR);
    const a = roomOfTile(d.tile1); const b = roomOfTile(d.tile2);
    addFloor(room(a), hexes); if (b !== a) addFloor(room(b), hexes);
    if (d.map_item_kind === 7 && b !== a) {
      // The door opens into the later room; reading that room's section reveals it.
      const into = sectionOfTile.get(d.tile2);
      doors.push({ hex: hexes[0], rooms: [a, b], ...(into && into.section_index !== sections[0]?.section_index && /^\d/.test(into.label) ? { section: into.label } : {}), name: images.get(d.info_id)?.name ?? 'Door' });
    }
  }
  for (const s of ms.start ?? []) { const r = room(roomOfTile(s.tile1)); const hexes = hexesOf(s, DIR); r.start.push(...hexes); addFloor(r, hexes); }
  for (const o of [...(ms.overlays ?? []), ...(ms.tokens ?? [])]) {
    const r = room(roomOfTile(o.tile1)); const hexes = hexesOf(o, DIR);
    const kind = o.map_item_kind === 3 ? null : KIND[o.map_item_kind] ?? 'prop';
    if (FLOOR_KINDS.has(o.map_item_kind)) addFloor(r, hexes);
    if (kind) r.props.push({ kind, name: images.get(o.info_id)?.name ?? infos.get(o.info_id)?.name ?? 'Overlay', hexes });
  }
  for (const m of ms.monsters ?? []) {
    const r = room(roomOfTile(m.tile1));
    const name = infos.get(m.info_id)?.name ?? images.get(m.info_id)?.name ?? `monster-${m.info_id}`;
    const v = m.variants ?? ['normal', 'normal', 'normal'];
    r.monsters.push({ name: slug(name), hex: { q: m.q, r: m.r }, byPartySize: [place(v[0]), place(v[0]), place(v[1]), place(v[2])], aliases: [slug(infos.get(m.info_id)?.object_code ?? '')].filter(Boolean) });
    addFloor(r, [{ q: m.q, r: m.r }]);
  }
  const all = [...rooms.values()];
  const floor = new Set(all.flatMap(r => r.floor.map(key)));
  const strays = all.flatMap(r => r.monsters).filter(m => !floor.has(key(m.hex)));
  if (strays.length) problems.push(`scenario ${code}: ${strays.length} monsters off the tiles`);
  const goal = /all enemies in it are dead/i.test(info.goal ?? '') ? { type: 'defeat-all' } : null;
  layouts[code] = { index: code, name: info.name, rooms: all, doors, goal, source: 'site' };
  // Book pages: scenario-book pages are numbered ("4"), section pages are "<scenario>.<section>" ("001.011.1").
  const pages = info.pages ?? [];
  const scenarioPages = pages.filter(p => /^\d+$/.test(p.page_path)).map(p => `scenario/${p.page_path.padStart(3, '0')}.webp`);
  const sectionPages: Record<string, string> = {};
  for (const p of pages) {
    const m = /^\d+\.(\d+)\.(.+)$/.exec(p.page_path);
    if (m) sectionPages[p.hide?.[0]?.label ?? `${Number(m[1])}.${m[2]}`] = `section/${p.page_path}.webp`;
  }
  story[code] = { name: info.name, goal: info.goal ?? null, conclusion: info.conclusion ?? null, scenarioPages, sectionPages,
    sections: (info.sections ?? []).map(s => ({ label: s.label, specialRules: s.special_rules ?? null })) };
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, outName), JSON.stringify(layouts));
writeFileSync(join(out, 'site-story.json'), JSON.stringify(story));
writeFileSync(join(out, 'problems.txt'), problems.join('\n'));
console.log(`${Object.keys(layouts).length} layouts from ${maps.length} maps → ${join(out, outName)}`);
for (const p of problems.slice(0, 10)) console.log(`  problem: ${p}`);
if (problems.length > 10) console.log(`  ... ${problems.length - 10} more in problems.txt`);
