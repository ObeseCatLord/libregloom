// Viewer for a private Digital import served by the dev server. It draws a
// scenario's rooms, placements and the saved party with Libregloom's own art.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeRenderer } from './gl';
import { hexKey, type Hex } from './hex';
import { heroRecipe, monsterRecipe } from './art/kit';
import { drawBoard, frameBoard, ring, standFigure, tileGeometry, type Pickable } from './art/scenario-board';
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
const renderer = makeRenderer({ antialias: true });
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
let index: Index = [];
let classes: ImportedClass[] = [];
let cards = new Map<number, ImportedCard>();
let monsterClasses = new Map<string, ImportedMonsterClass>();
let party: ImportedParty | null = null;
let current: ImportedScenario | null = null;
let revision = 0;
const pickables: Pickable[] = [];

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

  $('#scenario-title').textContent = scenario.title;
  $('#board-caption').textContent = `${scenario.rooms.length} rooms · ${new Set(scenario.rooms.flatMap(r => r.tiles.map(hexKey))).size} floor hexes · `
    + `${placed.length} monsters for ${size} characters · monster level ${level} · goal: ${scenario.winObjectives.join('; ') || 'unknown'}`;

  mixers.length = 0;
  pickables.length = 0;
  const boardDrawn = drawBoard(board, torches, {
    title: scenario.title,
    rooms: scenario.rooms.map(r => ({ ...r, revealed: revealedRooms.has(r.id) })),
    props, starts: scenario.starts,
  }, pickables, () => request !== revision);
  const shownMonsters = placed.filter(m => revealedRooms.has(m.room));
  let glowing = 0;
  const stand = async (hex: Hex, plateMaterial: T.Material, text: string, recipe: Parameters<typeof standFigure>[2], size: number) => {
    const { figure, loaded } = standFigure(hex, plateMaterial, recipe, size);
    board.add(figure);
    pickables.push({ object: figure, hex, kind: 'figure', text });
    const built = await loaded;
    if (request !== revision) return;
    // Cap glowing figures so a room of fire demons doesn't swamp the shaders.
    if (built.light && glowing++ >= 6) built.light.removeFromParent();
    if (built.mixer) mixers.push(built.mixer);
  };
  const figureLoads = shownMonsters.map(m => stand(m.hex, ring[m.kind!], monsterText(m.classId, m.kind!, level), monsterRecipe(m.classId), 1.25));
  const heroes = party?.members ?? [];
  const heroLoads = scenario.starts.slice(0, size).map((hex, i) => {
    const member = heroes[i];
    return stand(hex, ring.hero, member ? `${member.name} · ${className(member.classId)} level ${member.level}` : `Hero ${i + 1}`,
      heroRecipe(member?.classId ?? '', i), 1.35);
  });

  frame();
  showMonsters(placed, revealedRooms, level);
  render();
  await Promise.all([...figureLoads, ...heroLoads, boardDrawn]);
  if (request !== revision) return;
  stage.dataset.ready = 'ready';
  render();
}

function frame() {
  frameBoard(board, camera, orbit.target, moon);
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
