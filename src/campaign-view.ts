// Viewer for a private Digital import served by the dev server. It draws a
// scenario's rooms, placements and the saved party with Libregloom's own art.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { hexKey, hexToWorld, type Hex } from './hex';
import { buildFigure, heroRecipe, kitModel, monsterRecipe, obstacleModel, pick, settingOf, type Setting } from './art/kit';
import { Torchlight } from './art/torchlight';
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
scene.background = new T.Color('#100f0d');
scene.fog = new T.FogExp2('#100f0d', .018);
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
stage.append(renderer.domElement);
const camera = new T.PerspectiveCamera(36, 1, .1, 400);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = false;
orbit.maxPolarAngle = Math.PI * .48;
// Dim cool fill so unlit corners stay readable; torches carry the warm light.
scene.add(new T.HemisphereLight('#9aa8c4', '#3a2c20', 1.1));
const moon = new T.DirectionalLight('#a8bce6', .9);
moon.position.set(-8, 16, 10);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.bias = -.0015;
scene.add(moon, moon.target);
const board = new T.Group();
scene.add(board);
const torches = new Torchlight();
scene.add(torches.group);
const mixers: T.AnimationMixer[] = [];
const clock = new T.Clock();
const render = () => renderer.render(scene, camera);
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), .1);
  for (const m of mixers) m.update(dt);
  torches.update(clock.elapsedTime);
  render();
});
new ResizeObserver(() => {
  if (!stage.clientHeight) return;
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
}).observe(stage);

// Wall hexes and multi-hex obstacles arrived with importer 2 (src/import/digital.ts).
const NEEDS_IMPORTER = 2;
const tileGeometry = new T.CylinderGeometry(.98, .99, .16, 6);
const palettes: Record<Setting, { floor: string[]; wall: string; cap: string }> = {
  crypt: { floor: ['#6d6a64', '#7a766e', '#66645f'], wall: '#3c3934', cap: '#4b4740' },
  cave: { floor: ['#6e5f4c', '#7a6a55', '#665846'], wall: '#3a3128', cap: '#4a3f33' },
  forest: { floor: ['#5f6e45', '#6b7a4c', '#58663f'], wall: '#2f3a26', cap: '#3e4a30' },
  building: { floor: ['#7a6248', '#866c50', '#715a42'], wall: '#463c34', cap: '#574b40' },
};
const materialCache = new Map<string, T.MeshStandardMaterial>();
const stone = (color: string, roughness = .92) => {
  if (!materialCache.has(color)) materialCache.set(color, new T.MeshStandardMaterial({ color, roughness }));
  return materialCache.get(color)!;
};
const hiddenMaterial = new T.MeshStandardMaterial({ color: '#23251f' });
const startMaterial = new T.MeshStandardMaterial({ color: '#3f8a80', emissive: '#1d5a52', emissiveIntensity: .35 });
// Wall hexes: the half hexes at a map tile's border, impassable in the game.
const wallGeometry = new T.CylinderGeometry(.97, 1, 1, 6);
const capGeometry = new T.CylinderGeometry(.9, .97, .12, 6);
const ringGeometry = new T.CylinderGeometry(.56, .6, .1, 28);
const ring = { normal: new T.MeshStandardMaterial({ color: '#e9e4d6' }), elite: new T.MeshStandardMaterial({ color: '#d9a632', metalness: .5, roughness: .35 }), hero: new T.MeshStandardMaterial({ color: '#52b0a7', emissive: '#1d5a52', emissiveIntensity: .3 }) };
function mesh(geometry: T.BufferGeometry, material: T.Material, y: number) {
  const m = new T.Mesh(geometry, material);
  m.position.y = y;
  m.castShadow = m.receiveShadow = true;
  return m;
}
const hazardLook: Record<string, () => T.Object3D> = {
  water: () => mesh(new T.CylinderGeometry(.92, .92, .03, 6), new T.MeshStandardMaterial({ color: '#2a5a7a', transparent: true, opacity: .75, roughness: .1, metalness: .3 }), .02),
  coals: () => mesh(new T.CylinderGeometry(.9, .9, .04, 6), new T.MeshStandardMaterial({ color: '#4a1a0a', emissive: '#ff4a10', emissiveIntensity: .9 }), .03),
  pit: () => mesh(new T.CylinderGeometry(.85, .7, .03, 6), new T.MeshBasicMaterial({ color: '#050404' }), .02),
  thorns: () => {
    const g = new T.Group();
    const m = new T.MeshStandardMaterial({ color: '#4a5a2a' });
    for (let i = 0; i < 7; i++) { const c = mesh(new T.ConeGeometry(.07, .4, 5), m, .2); c.position.x = Math.cos(i * 2.2) * .45; c.position.z = Math.sin(i * 2.2) * .45; c.rotation.z = Math.sin(i) * .4; g.add(c); }
    return g;
  },
  plate: () => mesh(new T.CylinderGeometry(.5, .5, .05, 6), new T.MeshStandardMaterial({ color: '#9aa7b5', metalness: .6, roughness: .4 }), .03),
  prop: () => mesh(new T.BoxGeometry(.6, .5, .6), stone('#6f5a43'), .25),
};
const coinGeometry = new T.CylinderGeometry(.13, .13, .035, 18);
const gold = new T.MeshStandardMaterial({ color: '#f0c040', metalness: .85, roughness: .3, emissive: '#5a3a00', emissiveIntensity: .4 });
const placedKit = async (name: string, size: number, footprint = false) => {
  const { scene: source } = await kitModel(name);
  const copy = clone(source);
  copy.traverse(o => { if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true; });
  copy.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(copy, true);
  const s = box.getSize(new T.Vector3());
  const c = box.getCenter(new T.Vector3());
  copy.position.sub(new T.Vector3(c.x, box.min.y, c.z));
  const g = new T.Group();
  g.add(copy);
  g.scale.setScalar(size / (footprint ? Math.max(s.x, s.z) : s.y));
  return g;
};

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
  torches.clear();
  mixers.length = 0;
  pickables.length = 0;
  const setting = settingOf(scenario.title);
  const palette = palettes[setting];
  const seedOf = (h: Hex) => h.q * 73856093 ^ h.r * 19349663;
  const roomOf = new Map<string, string>();
  for (const room of scenario.rooms) {
    for (const hex of room.tiles) {
      const key = hexKey(hex);
      if (roomOf.has(key) && revealedRooms.has(roomOf.get(key)!)) continue;
      roomOf.set(key, room.id);
      const shown = revealedRooms.has(room.id);
      const tile = new T.Mesh(tileGeometry, !shown ? hiddenMaterial : starts.has(key) ? startMaterial : stone(pick(palette.floor, seedOf(hex))));
      const { x, z } = hexToWorld(hex);
      tile.position.set(x, -.08 + (shown ? (seedOf(hex) % 7) * .004 : 0), z);
      tile.receiveShadow = true;
      tile.name = key;
      board.add(tile);
      pickables.push({ object: tile, text: `${room.name} · hex ${hex.q},${hex.r}${starts.has(key) ? ' · starting position' : ''}${shown ? '' : ' · not yet revealed'}` });
    }
  }
  // Walls: stacked stone with a little height variation, and sconces on the
  // walls that face a revealed floor.
  const near = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const walled = new Map<string, { hex: Hex; shown: boolean; height: number }>();
  for (const room of scenario.rooms) {
    const shown = revealedRooms.has(room.id);
    for (const hex of room.walls ?? []) {
      const key = hexKey(hex);
      if (roomOf.has(key) || (walled.get(key)?.shown ?? false)) continue;
      const height = shown ? .75 + (Math.abs(seedOf(hex)) % 5) * .07 : .18;
      walled.set(key, { hex, shown, height });
    }
  }
  for (const { hex, shown, height } of walled.values()) {
    const { x, z } = hexToWorld(hex);
    const wall = new T.Mesh(wallGeometry, shown ? stone(palette.wall) : hiddenMaterial);
    wall.scale.y = height;
    wall.position.set(x, height / 2 - .16, z);
    wall.castShadow = wall.receiveShadow = shown;
    board.add(wall);
    if (shown) {
      const cap = new T.Mesh(capGeometry, stone(palette.cap));
      cap.position.set(x, height - .1, z);
      cap.rotation.y = (seedOf(hex) % 3) * .08;
      cap.castShadow = cap.receiveShadow = true;
      board.add(cap);
    }
    pickables.push({ object: wall, text: 'Wall' });
  }
  const shownFloor = new Set([...roomOf].filter(([, r]) => revealedRooms.has(r)).map(([k]) => k));
  const sconces: { hex: Hex; toward: Hex; height: number }[] = [];
  const taken: Hex[] = [];
  const distance = (a: Hex, b: Hex) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  for (const { hex, shown, height } of [...walled.values()].sort((a, b) => seedOf(a.hex) - seedOf(b.hex))) {
    if (!shown) continue;
    const facing = near.map(([dq, dr]) => ({ q: hex.q + dq, r: hex.r + dr })).filter(h => shownFloor.has(hexKey(h)));
    if (!facing.length || taken.some(t => distance(t, hex) < 4)) continue;
    taken.push(hex);
    sconces.push({ hex, toward: facing[0], height });
  }
  // Shadows from the sconces nearest the middle of the revealed area.
  const middle = [...shownFloor].map(k => k.split(',').map(Number)).reduce((a, [q, r]) => [a[0] + q / shownFloor.size, a[1] + r / shownFloor.size], [0, 0]);
  const byCenter = [...sconces].sort((a, b) => distance(a.hex, { q: middle[0], r: middle[1] }) - distance(b.hex, { q: middle[0], r: middle[1] }));
  for (const [i, s] of byCenter.slice(0, 16).entries()) {
    const from = hexToWorld(s.hex); const to = hexToWorld(s.toward);
    const at = new T.Vector3(from.x, s.height + .35, from.z).lerp(new T.Vector3(to.x, s.height + .35, to.z), .42);
    torches.add(at, new T.Vector3(to.x, 0, to.z), i < 5, setting === 'forest' ? .8 : 1);
  }

  const at = (hex: Hex) => hexToWorld(hex);
  const propLoads = props.map(async prop => {
    const { x, z } = at(prop.hex);
    const holder = new T.Group();
    holder.position.set(x, 0, z);
    holder.rotation.y = -prop.rotation * Math.PI / 180;
    board.add(holder);
    pickables.push({ object: holder, text: `${prop.prefab} (${prop.kind}) in ${prop.room}` });
    const p = prop.prefab;
    if (prop.kind === 'door') holder.add(await placedKit('kenney-gate', 1.7, true));
    else if (prop.kind === 'chest') {
      holder.add(await placedKit('kenney-chest', .75, true));
      if (/goal/i.test(p)) { const glow = new T.PointLight('#ffd060', 2.5, 2.5); glow.position.y = .8; holder.add(glow); }
    } else if (prop.kind === 'loot') {
      // A small heap of flat coins.
      for (let i = 0; i < 9; i++) {
        const coin = mesh(coinGeometry, gold, .03 + Math.floor(i / 4) * .045 + (i % 4) * .012);
        const a = i * 2.4; const r = i < 4 ? .2 : i < 8 ? .09 : 0;
        coin.position.x = Math.cos(a) * r; coin.position.z = Math.sin(a) * r;
        coin.rotation.set(Math.sin(i) * .25, 0, Math.cos(i * 1.7) * .25);
        holder.add(coin);
      }
    } else if (prop.kind === 'trap') holder.add(await placedKit('kenney-trap', .8, true));
    else if (/pit/i.test(p)) for (const hex of prop.hexes ?? [prop.hex]) holder.add(local(hazardLook.pit(), hex, prop, x, z));
    else if (prop.kind === 'obstacle') {
      // One dressing piece per hex the obstacle covers, placed relative to the holder.
      for (const hex of prop.hexes ?? [prop.hex]) {
        const name = obstacleModel(setting, seedOf(hex));
        const piece = await placedKit(name, name === 'kenney-column' || name === 'kenney-banner' ? 1.4 : .95, name !== 'kenney-column' && name !== 'kenney-banner');
        piece.rotation.y = (seedOf(hex) % 6) * Math.PI / 3;
        holder.add(local(piece, hex, prop, x, z));
      }
    } else if (prop.kind === 'difficult') holder.add(await placedKit('kenney-stones', .85, true));
    else if (/water/i.test(p)) holder.add(hazardLook.water());
    else if (/coals/i.test(p)) holder.add(hazardLook.coals());
    else if (/thorn/i.test(p)) holder.add(hazardLook.thorns());
    else if (prop.kind === 'plate') holder.add(hazardLook.plate());
    else if (/visualeffect/i.test(p)) return;
    else holder.add(hazardLook.prop());
  });

  const shownMonsters = placed.filter(m => revealedRooms.has(m.room));
  let glowing = 0;
  const stand = async (hex: Hex, plateMaterial: T.Material, text: string, build: () => Promise<{ object: T.Group; mixer?: T.AnimationMixer; light?: T.PointLight }>) => {
    const { x, z } = at(hex);
    const figure = new T.Group();
    figure.position.set(x, 0, z);
    const plate = new T.Mesh(ringGeometry, plateMaterial);
    plate.position.y = .05;
    plate.castShadow = plate.receiveShadow = true;
    figure.add(plate);
    board.add(figure);
    pickables.push({ object: figure, text });
    const built = await build();
    if (request !== revision) return;
    // Cap glowing figures so a room of fire demons doesn't swamp the shaders.
    if (built.light && glowing++ >= 6) built.light.removeFromParent();
    built.object.position.y = .1;
    built.object.rotation.y = ((Math.abs(seedOf(hex)) % 7) - 3) * .2;
    figure.add(built.object);
    if (built.mixer) mixers.push(built.mixer);
  };
  const figureLoads = shownMonsters.map(m => stand(m.hex, ring[m.kind!], monsterText(m.classId, m.kind!, level), () => buildFigure(monsterRecipe(m.classId), 1.25)));
  const heroes = party?.members ?? [];
  const heroLoads = scenario.starts.slice(0, size).map((hex, i) => {
    const member = heroes[i];
    return stand(hex, ring.hero, member ? `${member.name} · ${className(member.classId)} level ${member.level}` : `Hero ${i + 1}`,
      () => buildFigure(heroRecipe(member?.classId ?? '', i), 1.35));
  });

  frame();
  showMonsters(placed, revealedRooms, level);
  render();
  await Promise.all([...figureLoads, ...heroLoads, ...propLoads]);
  if (request !== revision) return;
  stage.dataset.ready = 'ready';
  render();
}

/** Places a per-hex piece of a multi-hex prop inside its rotated holder. */
function local(piece: T.Object3D, hex: Hex, prop: { rotation: number }, x: number, z: number) {
  const w = hexToWorld(hex);
  piece.position.add(new T.Vector3(w.x - x, 0, w.z - z).applyAxisAngle(new T.Vector3(0, 1, 0), prop.rotation * Math.PI / 180));
  return piece;
}

function frame() {
  const box = new T.Box3().setFromObject(board);
  const center = box.getCenter(new T.Vector3());
  const radius = Math.max(7, box.getSize(new T.Vector3()).length() / 2.1);
  orbit.target.copy(center);
  // Fit the moonlight's shadow camera to the board.
  const half = box.getSize(new T.Vector3()).length() / 2 + 2;
  Object.assign(moon.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 80 });
  moon.shadow.camera.updateProjectionMatrix();
  moon.target.position.copy(center);
  moon.position.copy(center).add(new T.Vector3(-8, 16, 10));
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
