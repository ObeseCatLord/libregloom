// Private importer for an owned Gloomhaven Digital install.
//   npm run import-digital -- [--install DIR] [--save FILE.dat] [--out DIR]
// Writes neutral JSON into a private, CACHEDIR-tagged cache (default
// ~/.cache/libregloom/digital). Never commit or share that directory.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import {
  IMPORTER_VERSION, Localizer, readAbilityCard, readClass, readEnemy, readLevel, readParty, readYaml,
  type ImportedCard, type ImportedMonsterClass, type ImportedScenario,
} from '../src/import/digital';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);

const candidates = [
  args.get('install'),
  process.env.GLOOMHAVEN_INSTALL,
  join(homedir(), '.local/share/Steam/steamapps/common/Gloomhaven'),
  join(homedir(), '.steam/steam/steamapps/common/Gloomhaven'),
  ...steamLibraries().map(lib => join(lib, 'steamapps/common/Gloomhaven')),
].filter((p): p is string => !!p);
const install = candidates.find(p => existsSync(join(p, 'Rulebase', 'Global.ruleset')));
if (!install) { console.error('Could not find a Gloomhaven install. Pass --install DIR.'); process.exit(2); }
const out = resolve(args.get('out') ?? join(homedir(), '.cache/libregloom/digital'));

function steamLibraries(): string[] {
  const vdf = join(homedir(), '.local/share/Steam/steamapps/libraryfolders.vdf');
  if (!existsSync(vdf)) return [];
  return [...readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)].map(m => m[1]);
}

const buildId = (() => {
  const acf = join(install, '..', '..', 'appmanifest_780290.acf');
  return existsSync(acf) ? readFileSync(acf, 'utf8').match(/"buildid"\s+"(\d+)"/)?.[1] ?? 'unknown' : 'unknown';
})();

const rulebase = join(install, 'Rulebase');
const dlcDirs = existsSync(join(rulebase, 'DLC'))
  ? readdirSync(join(rulebase, 'DLC')).map(d => join(rulebase, 'DLC', d)).filter(d => statSync(d).isDirectory()) : [];
const rulesets = (kind: string) => [join(rulebase, `${kind}.ruleset`), ...dlcDirs.map(d => join(d, `${basename(d)}_${kind}.ruleset`))]
  .filter(existsSync);

const fingerprints: Record<string, string> = {};
function read(path: string) {
  const bytes = readFileSync(path);
  fingerprints[path.slice(install.length + 1)] = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  return new Uint8Array(bytes);
}

const csvs = [join(install, 'LanguageExport.csv'), ...findFiles(rulebase, /\.csv$/i), ...findFiles(join(install, 'GH_Data', 'StreamingAssets'), /LangUpdate.*\.csv$/i)]
  .filter(existsSync);
const text = new Localizer(csvs.map(p => new TextDecoder().decode(read(p))));

function findFiles(dir: string, pattern: RegExp, depth = 3): string[] {
  if (!existsSync(dir) || depth < 0) return [];
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? findFiles(p, pattern, depth - 1) : pattern.test(name) ? [p] : [];
  });
}

const problems: string[] = [];
const yamlEntries = (kinds: string[], folder: string) => kinds.flatMap(rulesets).flatMap(path => {
  const zip = unzipSync(read(path), { filter: f => f.name.startsWith(`${folder}/`) && f.name.endsWith('.yml') });
  return Object.entries(zip).flatMap(([name, bytes]) => {
    try { return [{ name, doc: readYaml(new TextDecoder().decode(bytes)) }]; }
    catch (error) { problems.push(`${basename(path)}:${name}: ${(error as Error).message.split('\n')[0]}`); return []; }
  });
});

// Classes and their ability cards.
const cards: ImportedCard[] = [];
for (const { name, doc } of yamlEntries(['Global'], 'AbilityCard')) {
  try { cards.push(readAbilityCard(doc, name, text)); } catch (e) { problems.push(`${name}: ${(e as Error).message}`); }
}
const classes = yamlEntries(['Global'], 'Character').map(({ doc }) => readClass(doc, cards, text));

// Monster classes from every ruleset, later files override earlier ones.
const monsters = new Map<string, ImportedMonsterClass>();
for (const { doc } of yamlEntries(['Shared', 'Campaign'], 'Enemy')) {
  if (doc.Parser === 'Enemy' && doc.ID) { const m = readEnemy(doc, text); monsters.set(m.id, m); }
}
const monsterCards = yamlEntries(['Shared', 'Campaign'], 'EnemyCard').map(({ name, doc }) => ({
  id: Number(doc.ID), file: basename(name, '.yml'), initiative: Number(doc.Initiative), shuffle: doc.Shuffle === true, data: doc.Data,
}));

// Scenario levels.
const scenarios: ImportedScenario[] = [];
for (const path of rulesets('Campaign')) {
  const zip = unzipSync(read(path), { filter: f => f.name.startsWith('CustomLevels/') && f.name.endsWith('.lvldat') });
  for (const [name, bytes] of Object.entries(zip)) {
    try { scenarios.push(readLevel(basename(name, '.lvldat'), bytes, text)); }
    catch (e) { problems.push(`${name}: ${(e as Error).message}`); }
  }
}
scenarios.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
// Consistency check on the wall reading: nothing that stands on the board
// should start on a wall hex or off the map.
for (const s of scenarios) {
  const k = (h: { q: number; r: number }) => `${h.q},${h.r}`;
  const floor = new Set(s.rooms.flatMap(r => r.tiles.map(k)));
  const off = [
    ...s.monsters.map(m => ({ what: m.classId, hex: m.hex })),
    ...s.starts.map(hex => ({ what: 'start', hex })),
    ...s.props.flatMap(p => p.hexes.map(hex => ({ what: p.prefab, hex }))),
  ].filter(x => !floor.has(k(x.hex)));
  if (off.length) problems.push(`${s.id}: ${off.length} placements off the floor (${[...new Set(off.map(x => x.what))].slice(0, 4).join(', ')})`);
}

// Optional campaign save.
const savePath = args.get('save') ?? findSave();
function findSave() {
  const roots = [install, ...candidates].map(p => resolve(p, '..', '..', 'compatdata', '780290', 'pfx', 'drive_c', 'users', 'steamuser',
    'AppData', 'LocalLow', 'FlamingFowlStudios', 'Gloomhaven', 'GloomSaves', 'Campaign'));
  const saves = roots.filter(existsSync).flatMap(root => readdirSync(root).map(d => join(root, d, `${d}.dat`))).filter(existsSync);
  return saves.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}
const party = savePath ? readParty(basename(dirname(savePath)).replace(/^Campaign_|__\d+$/g, '').replace(/_/g, ' '), read(savePath)) : null;

// Stage, then swap the finished cache in.
const stage = `${out}.staging-${process.pid}`;
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, 'scenarios'), { recursive: true });
const write = (file: string, value: unknown) => writeFileSync(join(stage, file), JSON.stringify(value));
write('classes.json', classes);
write('cards.json', cards);
write('monsters.json', [...monsters.values()]);
write('monster-cards.json', monsterCards);
for (const s of scenarios) write(`scenarios/${s.id}.json`, s);
write('scenarios/index.json', scenarios.map(s => ({ id: s.id, title: s.title, rooms: s.rooms.length, monsters: s.monsters.length })));
if (party) write('party.json', party);
const gameplayFingerprint = createHash('sha256').update(JSON.stringify(Object.entries(fingerprints).filter(([k]) => /ruleset$/.test(k)).sort())).digest('hex').slice(0, 16);
write('manifest.json', {
  format: 'libregloom-digital-import', importer: IMPORTER_VERSION, buildId, gameplayFingerprint,
  importedAt: new Date().toISOString(), sources: fingerprints, problems,
  counts: { classes: classes.length, cards: cards.length, monsters: monsters.size, monsterCards: monsterCards.length, scenarios: scenarios.length, party: party?.members.length ?? 0 },
});
writeFileSync(join(stage, 'CACHEDIR.TAG'), 'Signature: 8a477f597d28d172789f06886806bc55\n# Libregloom private import of an owned game. Regenerable; do not back up or share.\n');
rmSync(out, { recursive: true, force: true });
mkdirSync(dirname(out), { recursive: true });
renameSync(stage, out);
console.log(`Imported build ${buildId} into ${out}`);
console.log(JSON.stringify({ classes: classes.length, cards: cards.length, monsters: monsters.size, scenarios: scenarios.length, party: party?.members.map(m => `${m.name} (${m.classId} L${m.level})`) ?? null, problems: problems.length }));
for (const p of problems.slice(0, 15)) console.log(`  problem: ${p}`);
