// Viewer for a private Digital import served by the dev server. It draws a
// scenario's rooms, placements and the saved party with Libregloom's own art.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { hexKey, hexToWorld, type Hex } from './hex';
import type {
  ImportedCard, ImportedClass, ImportedMonsterClass, ImportedParty, ImportedScenario, Placement,
} from './import/digital';
import './style.css';
import './audition.css';

const $ = <E extends HTMLElement>(s: string) => document.querySelector<E>(s)!;
const stage = $<HTMLElement>('#stage');
const status = $<HTMLElement>('#import-status');
const scenarioSelect = $<HTMLSelectElement>('#scenario');
const partySize = $<HTMLSelectElement>('#party-size');
const reveal = $<HTMLInputElement>('#reveal');
const hover = $<HTMLElement>('#hover');
const base = '/private/digital/';

type Index = { id: string; title: string; rooms: number; monsters: number }[];
const get = async <V>(path: string): Promise<V> => {
  const response = await fetch(base + path);
  if (!response.ok) throw Error(`${path}: ${response.status}`);
  return response.json() as Promise<V>;
};

const scene = new T.Scene();
scene.background = new T.Color('#202823');
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = T.ACESFilmicToneMapping;
stage.append(renderer.domElement);
const camera = new T.PerspectiveCamera(36, 1, .1, 400);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = false;
orbit.maxPolarAngle = Math.PI * .48;
scene.add(new T.HemisphereLight('#fff0d6', '#62766f', 2.5));
const sun = new T.DirectionalLight('#ffddb0', 2.8);
sun.position.set(-8, 16, 10);
scene.add(sun);
const board = new T.Group();
scene.add(board);
const render = () => renderer.render(scene, camera);
orbit.addEventListener('change', render);
new ResizeObserver(() => {
  if (!stage.clientHeight) return;
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  render();
}).observe(stage);

// Wall hexes and multi-hex obstacles arrived with importer 2 (src/import/digital.ts).
const NEEDS_IMPORTER = 2;
const tileGeometry = new T.CylinderGeometry(.98, .99, .16, 6);
const tileMaterials = ['#777e71', '#939383', '#788778'].map(color => new T.MeshStandardMaterial({ color }));
const hiddenMaterial = new T.MeshStandardMaterial({ color: '#3b423d' });
const startMaterial = new T.MeshStandardMaterial({ color: '#4f8f86' });
// Wall hexes: the half hexes at a map tile's border, impassable in the game.
const wallGeometry = new T.CylinderGeometry(.97, 1, .5, 6);
const wallMaterial = new T.MeshStandardMaterial({ color: '#2b2622', roughness: .95 });
const hiddenWallMaterial = new T.MeshStandardMaterial({ color: '#25282a' });
const ringGeometry = new T.CylinderGeometry(.56, .6, .1, 28);
const ring = { normal: new T.MeshStandardMaterial({ color: '#e9e4d6' }), elite: new T.MeshStandardMaterial({ color: '#d9a632', metalness: .4, roughness: .4 }), hero: new T.MeshStandardMaterial({ color: '#52b0a7' }) };
const propLook: Record<string, () => T.Object3D> = {
  obstacle: () => mesh(new T.CylinderGeometry(.82, .9, .7, 6), '#4b4d52', .35),
  trap: () => mesh(new T.ConeGeometry(.45, .35, 6), '#b54a3c', .2),
  hazard: () => mesh(new T.CylinderGeometry(.9, .9, .04, 6), '#c4632d', .03),
  difficult: () => mesh(new T.CylinderGeometry(.9, .9, .04, 6), '#8a7a4c', .03),
  plate: () => mesh(new T.CylinderGeometry(.5, .5, .05, 6), '#9aa7b5', .03),
  loot: () => mesh(new T.CylinderGeometry(.28, .28, .14, 16), '#e2b53d', .08),
  prop: () => mesh(new T.BoxGeometry(.6, .5, .6), '#6f5a43', .25),
};
function mesh(geometry: T.BufferGeometry, color: string, y: number) {
  const m = new T.Mesh(geometry, new T.MeshStandardMaterial({ color }));
  m.position.y = y;
  return m;
}

const models = new Map<string, Promise<T.Object3D>>();
const model = (file: string) => {
  if (!models.has(file)) models.set(file, new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/audition/${file}.glb`).then(g => g.scene));
  return models.get(file)!;
};
function fit(source: T.Object3D, height: number, footprint = false) {
  const copy = clone(source);
  copy.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(copy, true);
  const size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());
  const group = new T.Group();
  group.add(copy);
  group.scale.setScalar(height / (footprint ? Math.max(size.x, size.z) : size.y));
  copy.position.sub(new T.Vector3(center.x, box.min.y, center.z));
  return group;
}
const undead = /bones|spirit|corpse|skeleton|cultist|ghost|wraith|zombie/i;
const enemyModel = (classId: string) => (undead.test(classId) ? 'kaykit-skeleton' : 'kenney-orc');

let index: Index = [];
let classes: ImportedClass[] = [];
let cards = new Map<number, ImportedCard>();
let monsterClasses = new Map<string, ImportedMonsterClass>();
let party: ImportedParty | null = null;
let current: ImportedScenario | null = null;
let revision = 0;
const pickables: { object: T.Object3D; text: string }[] = [];

async function load() {
  stage.dataset.ready = 'loading';
  try {
    const manifest = await get<{ buildId: string; importer?: number; counts: Record<string, number>; problems: string[] }>('manifest.json');
    [index, classes] = await Promise.all([get<Index>('scenarios/index.json'), get<ImportedClass[]>('classes.json')]);
    cards = new Map((await get<ImportedCard[]>('cards.json')).map(c => [c.id, c]));
    monsterClasses = new Map((await get<ImportedMonsterClass[]>('monsters.json')).map(m => [m.id, m]));
    party = await get<ImportedParty>('party.json').catch(() => null);
    status.textContent = `Private import · build ${manifest.buildId} · ${manifest.counts.scenarios} scenarios · ${manifest.counts.cards} cards${manifest.problems.length ? ` · ${manifest.problems.length} import problems` : ''}`
      + ((manifest.importer ?? 1) < NEEDS_IMPORTER ? ' · this import is older than the viewer: run npm run import-digital again' : '');
    scenarioSelect.replaceChildren(...index.map(s => new Option(s.title, s.id)));
    const wanted = new URLSearchParams(location.search).get('scenario');
    scenarioSelect.value = wanted && index.some(s => s.id === wanted) ? wanted : index[0]?.id ?? '';
    if (party?.members.length) partySize.value = String(Math.min(4, Math.max(2, party.members.length)));
    showParty();
    await show();
  } catch (error) {
    stage.dataset.ready = 'missing';
    console.error(error);
    status.textContent = 'No private import found. Run "npm run import-digital" on a machine with Gloomhaven installed, then reload.';
  }
}

function scenarioLevel() {
  const levels = party?.members.map(m => m.level) ?? [1];
  return Math.ceil(levels.reduce((a, b) => a + b, 0) / levels.length / 2);
}

const visible = (p: Placement) => p !== null;

async function show() {
  const request = ++revision;
  stage.dataset.ready = 'loading';
  const scenario = await get<ImportedScenario>(`scenarios/${scenarioSelect.value}.json`);
  if (request !== revision) return;
  current = scenario;
  history.replaceState(null, '', `?scenario=${scenario.id}`);
  const size = Number(partySize.value) as 2 | 3 | 4;
  const level = scenarioLevel();
  const revealedRooms = new Set(scenario.rooms.filter(r => r.revealed || reveal.checked).map(r => r.id));
  const placed = scenario.monsters.map(m => ({ ...m, kind: m.byPartySize[size - 1] })).filter(m => visible(m.kind));
  const props = scenario.props.filter(p => visible(p.byPartySize[size - 1]) && (revealedRooms.has(p.room) || p.kind === 'door'));
  const starts = new Set(scenario.starts.map(hexKey));

  $('#scenario-title').textContent = scenario.title;
  $('#board-caption').textContent = `${scenario.rooms.length} rooms · ${new Set(scenario.rooms.flatMap(r => r.tiles.map(hexKey))).size} floor hexes · `
    + `${placed.length} monsters for ${size} characters · monster level ${level} · goal: ${scenario.winObjectives.join('; ') || 'unknown'}`;

  board.clear();
  pickables.length = 0;
  const roomOf = new Map<string, string>();
  for (const room of scenario.rooms) {
    for (const [i, hex] of room.tiles.entries()) {
      const key = hexKey(hex);
      if (roomOf.has(key) && revealedRooms.has(roomOf.get(key)!)) continue;
      roomOf.set(key, room.id);
      const shown = revealedRooms.has(room.id);
      const tile = new T.Mesh(tileGeometry, !shown ? hiddenMaterial : starts.has(key) ? startMaterial : tileMaterials[(i + hex.q) % 3]);
      const { x, z } = hexToWorld(hex);
      tile.position.set(x, -.08, z);
      tile.name = key;
      board.add(tile);
      pickables.push({ object: tile, text: `${room.name} · hex ${hex.q},${hex.r}${starts.has(key) ? ' · starting position' : ''}${shown ? '' : ' · not yet revealed'}` });
    }
  }
  const walled = new Set<string>();
  for (const room of scenario.rooms) {
    const shown = revealedRooms.has(room.id);
    for (const hex of room.walls ?? []) {
      const key = hexKey(hex);
      if (roomOf.has(key) || walled.has(key)) continue;
      walled.add(key);
      const wall = new T.Mesh(wallGeometry, shown ? wallMaterial : hiddenWallMaterial);
      const { x, z } = hexToWorld(hex);
      wall.position.set(x, shown ? .17 : -.08, z);
      if (!shown) wall.scale.y = .32;
      board.add(wall);
      pickables.push({ object: wall, text: `Wall · ${room.name}` });
    }
  }
  const at = (hex: Hex) => hexToWorld(hex);
  for (const prop of props) {
    const { x, z } = at(prop.hex);
    const holder = new T.Group();
    holder.position.set(x, 0, z);
    holder.rotation.y = -prop.rotation * Math.PI / 180;
    if (prop.kind === 'door') model('kenney-gate').then(m => { holder.add(fit(m, 1.6, true)); render(); });
    else if (prop.kind === 'chest') model('kenney-chest').then(m => { holder.add(fit(m, .8, true)); render(); });
    else if (prop.kind === 'obstacle') {
      // One block per hex the obstacle covers, placed relative to the holder.
      for (const hex of prop.hexes ?? [prop.hex]) {
        const block = propLook.obstacle();
        const w = at(hex);
        block.position.set(w.x - x, block.position.y, w.z - z).applyAxisAngle(new T.Vector3(0, 1, 0), prop.rotation * Math.PI / 180);
        holder.add(block);
      }
    }
    else holder.add((propLook[prop.kind] ?? propLook.prop)());
    board.add(holder);
    pickables.push({ object: holder, text: `${prop.prefab} (${prop.kind}) in ${prop.room}` });
  }

  const shownMonsters = placed.filter(m => revealedRooms.has(m.room));
  const figureLoads = shownMonsters.map(async m => {
    const { x, z } = at(m.hex);
    const figure = new T.Group();
    figure.position.set(x, 0, z);
    const plate = new T.Mesh(ringGeometry, ring[m.kind!]);
    plate.position.y = .05;
    figure.add(plate);
    board.add(figure);
    pickables.push({ object: figure, text: monsterText(m.classId, m.kind!, level) });
    const body = fit(await model(enemyModel(m.classId)), 1.4);
    body.position.y = .1;
    figure.add(body);
  });
  const heroes = party?.members ?? [];
  const heroLoads = scenario.starts.slice(0, size).map(async (hex, i) => {
    const { x, z } = at(hex);
    const figure = new T.Group();
    figure.position.set(x, 0, z);
    const plate = new T.Mesh(ringGeometry, ring.hero);
    plate.position.y = .05;
    figure.add(plate);
    board.add(figure);
    const member = heroes[i];
    pickables.push({ object: figure, text: member ? `${member.name} · ${className(member.classId)} level ${member.level}` : `Hero ${i + 1}` });
    const body = fit(await model(i % 2 ? 'kaykit-mage' : 'kaykit-knight'), 1.5);
    body.position.y = .1;
    figure.add(body);
  });

  frame();
  showMonsters(placed, revealedRooms, level);
  render();
  await Promise.all([...figureLoads, ...heroLoads]);
  if (request !== revision) return;
  stage.dataset.ready = 'ready';
  render();
}

function frame() {
  const box = new T.Box3().setFromObject(board);
  const center = box.getCenter(new T.Vector3());
  const radius = Math.max(8, box.getSize(new T.Vector3()).length() / 1.7);
  orbit.target.copy(center);
  camera.position.copy(center).add(new T.Vector3(0, 1.9, 1.15).multiplyScalar(radius));
  orbit.update();
}

const className = (id: string) => classes.find(c => c.id === id)?.name ?? id.replace(/ID$/, '');
function stats(classId: string, kind: 'normal' | 'elite', level: number) {
  const monster = monsterClasses.get(kind === 'elite' ? classId.replace(/ID$/, 'EliteID') : classId) ?? monsterClasses.get(classId);
  return { monster, values: monster?.levels[level] ?? {} };
}
function monsterText(classId: string, kind: 'normal' | 'elite', level: number) {
  const { monster, values } = stats(classId, kind, level);
  const listed = ['Health', 'Move', 'Attack', 'Range', 'Shield', 'Retaliate', 'Target']
    .filter(k => values[k] !== undefined && values[k] !== 0).map(k => `${k} ${String(values[k])}`).join(' · ');
  return `${kind === 'elite' ? 'Elite ' : ''}${monster?.name ?? classId} · level ${level} · ${listed}`;
}
function showMonsters(placed: (ImportedScenario['monsters'][number] & { kind: Placement })[], revealed: Set<string>, level: number) {
  const groups = new Map<string, { normal: number; elite: number; hidden: number }>();
  for (const m of placed) {
    const g = groups.get(m.classId) ?? { normal: 0, elite: 0, hidden: 0 };
    if (!revealed.has(m.room)) g.hidden++;
    else g[m.kind as 'normal' | 'elite']++;
    groups.set(m.classId, g);
  }
  $('#monster-summary').textContent = `Monsters · ${placed.length}`;
  $('#monster-list').replaceChildren(...[...groups].map(([id, g]) => {
    const li = document.createElement('li');
    const name = monsterClasses.get(id)?.name ?? id;
    li.innerHTML = '';
    const head = document.createElement('strong');
    head.textContent = `${name}: ${g.normal} normal, ${g.elite} elite${g.hidden ? `, ${g.hidden} in unrevealed rooms` : ''}`;
    const detail = document.createElement('div');
    detail.textContent = `${monsterText(id, 'normal', level)} | ${monsterText(id, 'elite', level).replace(/^Elite [^·]+· level \d+ · /, 'elite: ')}`;
    li.append(head, detail);
    return li;
  }));
}

function showParty() {
  const holder = $('#party');
  holder.replaceChildren();
  if (!party) { $('#party-title').textContent = 'Party · no save imported'; return; }
  $('#party-title').textContent = `Party · ${party.campaign}`;
  for (const member of party.members) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const cls = classes.find(c => c.id === member.classId);
    summary.textContent = `${member.name} · ${className(member.classId)} ${member.level} · ${cls?.health[member.level - 1] ?? '?'} HP · hand ${member.handCards.length}/${cls?.handSize ?? '?'}`;
    const list = document.createElement('ol');
    list.className = 'hand';
    for (const id of member.handCards) {
      const card = cards.get(id);
      const li = document.createElement('li');
      if (!card) { li.textContent = `Unknown card ${id}`; list.append(li); continue; }
      const title = document.createElement('strong');
      title.textContent = `${card.name} · ${card.initiative}`;
      const top = document.createElement('div');
      top.textContent = `Top: ${card.top.rows.join(' · ')}${card.top.lost ? ' · lost' : ''}`;
      const bottom = document.createElement('div');
      bottom.textContent = `Bottom: ${card.bottom.rows.join(' · ')}${card.bottom.lost ? ' · lost' : ''}`;
      li.append(title, top, bottom);
      list.append(li);
    }
    details.append(summary, list);
    holder.append(details);
  }
}

const raycaster = new T.Raycaster();
renderer.domElement.addEventListener('pointermove', event => {
  const rect = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new T.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
  const hits = raycaster.intersectObjects(pickables.map(p => p.object), true);
  if (!hits.length) { hover.textContent = ''; return; }
  // Prefer figures and props over the floor beneath them.
  const owners = hits.map(h => pickables.find(p => { let o: T.Object3D | null = h.object; while (o) { if (o === p.object) return true; o = o.parent; } return false; }));
  const best = owners.find(o => o && !(o.object instanceof T.Mesh && o.object.geometry === tileGeometry)) ?? owners[0];
  hover.textContent = best?.text ?? '';
});

scenarioSelect.addEventListener('change', () => { void show(); });
partySize.addEventListener('change', () => { void show(); });
reveal.addEventListener('change', () => { void show(); });
void load();
