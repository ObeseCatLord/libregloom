import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { gateLook, chestLook } from './art/prop-look';
import { settledPack } from './camp/figure';
import { cardModel, modelFor, portrait } from './art/skin/figures';
import { token } from './art/skin/tokens';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeRenderer } from './gl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { hexToWorld, type Hex } from './hex';
import { saltVault, type ContentPack } from './content/pack';
import { readCampaign, writeCampaign, type CampaignArchive, type PackModel } from './content/campaign-archive';
import './style.css';
import './audition.css';

const stage = document.querySelector<HTMLElement>('#stage')!;
const caption = document.querySelector<HTMLElement>('#board-caption')!;
const packStatus = document.querySelector<HTMLElement>('#pack-status')!;
const scenarioSelect = document.querySelector<HTMLSelectElement>('#scenarios')!;
const cardList = document.querySelector<HTMLOListElement>('#card-list')!;
const roster = document.querySelector<HTMLOListElement>('#audition-roster')!;
const scale = document.querySelector<HTMLSelectElement>('#scale')!;
const selectors = ['environment', 'hero', 'enemy'].map(id => document.querySelector<HTMLSelectElement>(`#${id}`)!);
const models = [
  [{ label: 'Chest', file: 'chest', kind: 'prop' }, { label: 'Gate', file: 'gate', kind: 'prop' }],
  [{ label: 'Bruiser', file: 'bruiser', kind: 'figure' }, { label: 'Mindthief', file: 'mindthief', kind: 'figure' }],
  [{ label: 'Bandit Scout', file: 'bandit-scout', kind: 'figure' }, { label: 'Living Bones', file: 'living-bones', kind: 'figure' }],
] as const;
const scene = new T.Scene();
scene.background = new T.Color('#202823');
const renderer = makeRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = T.ACESFilmicToneMapping;
stage.append(renderer.domElement);
const camera = new T.PerspectiveCamera(36, 1, .1, 280);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = false;
orbit.maxPolarAngle = Math.PI * .48;
scene.add(new T.HemisphereLight('#fff0d6', '#62766f', 2.5));
const sun = new T.DirectionalLight('#ffddb0', 2.8);
sun.position.set(-8, 16, 10);
scene.add(sun);
const floorGeometry = new T.CylinderGeometry(.98, .99, .16, 6);
const floors = ['#777e71', '#939383', '#788778'].map(color => new T.MeshStandardMaterial({ color }));
const bases = ['#52b0a7', '#d47d74'].map(color => new T.MeshStandardMaterial({ color }));
const baseGeometry = new T.CylinderGeometry(.53, .59, .1, 24);
const figures = new T.Group();
const board = new T.Group();
scene.add(board, figures);
let campaign: CampaignArchive | undefined;
let current = saltVault;
let revision = 0;
let framedLayout = '';

const archiveCache = new WeakMap<Uint8Array, Promise<T.Object3D>>();

function render() { renderer.render(scene, camera); }
orbit.addEventListener('change', render);
new ResizeObserver(() => {
  if (!stage.clientHeight) return;
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  render();
}).observe(stage);

function archiveAsset(bytes: Uint8Array) {
  if (!archiveCache.has(bytes)) {
    const manager = new T.LoadingManager();
    manager.setURLModifier(url => {
      if (!url.startsWith('blob:') && !/^data:(?:image\/(?:png|jpeg|webp)|application\/octet-stream);base64,/i.test(url)) {
        throw Error('Pack models must embed their buffers and textures.');
      }
      return url;
    });
    const data = new Uint8Array(bytes).buffer;
    archiveCache.set(bytes, new GLTFLoader(manager).parseAsync(data, '').then(gltf => gltf.scene));
  }
  return archiveCache.get(bytes)!;
}

function fillOptions() {
  selectors.forEach((select, i) => {
    select.replaceChildren(new Option('None', 'none'));
    for (const source of models[i]) select.add(new Option(source.label, source.file));
    campaign?.models.forEach((source, index) => {
      if ((source.kind === 'figure') === (i !== 0)) select.add(new Option(source.label, `pack-${index}`));
    });
    select.selectedIndex = 1;
  });
}

function stressBoard(counts: number[]) {
  return counts.flatMap((count, roomIndex) => {
    const roomQ = (roomIndex % 3) * 11;
    const roomR = Math.floor(roomIndex / 3) * 10;
    return Array.from({ length: count }, (_, i): Hex => ({ q: i % 7 + roomQ, r: Math.floor(i / 7) + roomR }));
  });
}

function presentation() {
  if (scale.value === 'sample') return { tiles: current.room.tiles, starts: current.room.starts, friendCount: 3, rooms: 1 };
  const counts = scale.value === 'dense' ? [34, 34, 34, 34, 34, 34] : [49, 49, 48];
  const tiles = stressBoard(counts);
  const enemyCount = scale.value === 'dense' ? 28 : 18;
  const starts = [
    tiles[0], tiles[1], tiles[7], tiles[8],
    ...Array.from({ length: enemyCount }, (_, i) => tiles[14 + Math.floor(i * (tiles.length - 15) / enemyCount)]),
  ];
  return { tiles, starts, friendCount: 4, rooms: counts.length };
}

async function selectedModel(index: number) {
  const value = selectors[index].value;
  if (value === 'none') return;
  if (value.startsWith('pack-') && campaign) {
    const model = campaign.models[Number(value.slice(5))];
    return { kind: model.kind, scene: await archiveAsset(campaign.assets[model.path]) };
  }
  const model = models[index].find(item => item.file === value)!;
  if (model.kind === 'prop') return { kind: model.kind, scene: value === 'gate' ? gateLook() : chestLook() };
  const kind = index === 1 ? 'hero' : 'monster';
  const pack = await settledPack();
  const source = pack?.models.get(modelFor(value, kind) ?? '');
  const card = !source && portrait(pack, value, kind);
  const figure = source || (card ? cardModel(card) : token(value, kind));
  if (card) await card.ready;
  return { kind: model.kind, scene: figure };
}

function normalize(source: T.Object3D, target: number, kind: PackModel['kind']) {
  const model = clone(source);
  model.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(model, true);
  const size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());
  const feet = new T.Box3();
  if (kind === 'figure') model.traverse(object => {
    if (/_Leg(?:Left|Right)$/i.test(object.name)) feet.expandByObject(object, true);
  });
  const base = feet.isEmpty() ? box.min.y : feet.min.y;
  const dimension = kind === 'figure' ? box.max.y - base : Math.max(size.x, size.z);
  if (!Number.isFinite(dimension) || dimension <= 0) throw Error('Model has empty bounds.');
  const group = new T.Group();
  group.add(model);
  group.scale.setScalar(target / dimension);
  model.position.sub(new T.Vector3(center.x, base, center.z));
  return group;
}

async function show() {
  const request = ++revision;
  stage.dataset.ready = 'loading';
  const { tiles, starts, friendCount, rooms } = presentation();
  caption.textContent = `${scale.value === 'sample' ? current.room.title : 'Synthetic layout'} · ${rooms} room${rooms === 1 ? '' : 's'} · ${tiles.length} hexes · ${starts.length - friendCount} enemies`;
  const coords = tiles.map(hexToWorld);
  const bounds = new T.Box3().setFromPoints(coords.map(({ x, z }) => new T.Vector3(x, 0, z)));
  const layout = `${scale.value}:${current.id}:${tiles.map(hex => `${hex.q},${hex.r}`).join(';')}`;
  if (layout !== framedLayout) {
    framedLayout = layout;
    const radius = Math.max(7.3, bounds.getSize(new T.Vector3()).length() / 1.9);
    orbit.target.copy(bounds.getCenter(new T.Vector3()));
    orbit.target.x += 1.1;
    camera.position.copy(orbit.target).add(new T.Vector3(.32, 1.8, 1.7).multiplyScalar(radius));
    orbit.update();
  }
  document.querySelector('#roster-summary')!.textContent = `Figures · ${starts.length}`;
  roster.replaceChildren(...starts.map((_, i) => {
    const row = document.createElement('li');
    const label = i < friendCount ? `Hero ${i + 1}` : `Enemy ${i - friendCount + 1}`;
    row.textContent = `${label} · ${6 + i % 8} HP · initiative ${12 + i * 7 % 78}`;
    return row;
  }));
  showCards(current);
  board.clear();
  figures.clear();
  coords.forEach(({ x, z }, i) => {
    const tile = new T.Mesh(floorGeometry, floors[i % floors.length]);
    tile.position.set(x, -.08, z);
    board.add(tile);
  });
  for (const [i, hex] of starts.entries()) {
    const { x, z } = hexToWorld(hex);
    const token = new T.Mesh(baseGeometry, bases[i < friendCount ? 0 : 1]);
    token.position.set(x, .05, z);
    figures.add(token);
  }
  render();
  try {
    const [environment, hero, enemy] = await Promise.all(selectors.map((_, i) => selectedModel(i)));
    if (request !== revision) return;
    if (environment) {
      const prop = normalize(environment.scene, environment.kind === 'room' ? 4.6 : 1.65, environment.kind);
      prop.position.set(bounds.max.x + 2.2, -.1, orbit.target.z - 1);
      figures.add(prop);
    }
    for (const [i, start] of starts.entries()) {
      const asset = i < friendCount ? hero : enemy;
      if (!asset) continue;
      const { x, z } = hexToWorld(start);
      const model = normalize(asset.scene, 1.55, asset.kind);
      model.position.set(x, .1, z);
      model.rotation.y = i < friendCount ? .35 : -.35;
      figures.add(model);
    }
    stage.dataset.ready = 'ready';
    render();
  } catch {
    if (request === revision) {
      stage.dataset.ready = 'error';
      packStatus.textContent = 'A model could not be loaded. Check that its buffers and textures are embedded.';
    }
  }
}

function showCards(pack: ContentPack) {
  document.querySelector<HTMLDetailsElement>('#cards')!.hidden = false;
  cardList.replaceChildren();
  const cards = scale.value === 'sample' ? pack.cards : Array.from({ length: 10 }, (_, i) => ({
    ...saltVault.cards[i % saltVault.cards.length],
    name: `Test card ${i + 1}`,
  }));
  document.querySelector('#cards summary')!.textContent = `Card catalog · ${cards.length}`;
  for (const card of cards) {
    const row = document.createElement('li');
    row.textContent = `${card.name} · ${card.initiative}. ${card.strikeText} ${card.strideText}`;
    cardList.append(row);
  }
}

selectors.forEach(select => select.addEventListener('change', () => { void show(); }));
scale.addEventListener('change', () => { void show(); });
scenarioSelect.addEventListener('change', () => {
  if (!campaign) return;
  current = campaign.encounters[scenarioSelect.selectedIndex];
  void show();
});
document.querySelector<HTMLInputElement>('#archive')!.addEventListener('change', async event => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 32 * 1024 * 1024) throw Error('Campaign archive exceeds 32 MiB.');
    campaign = readCampaign(new Uint8Array(await file.arrayBuffer()));
    current = campaign.encounters[0];
    scenarioSelect.replaceChildren(...campaign.encounters.map(item => new Option(item.room.title)));
    document.querySelector<HTMLElement>('#scenarios-label')!.hidden = false;
    packStatus.textContent = `${campaign.title} · ${campaign.encounters.length} encounter(s) · ${campaign.models.length} model(s)`;
    scale.value = 'sample';
    fillOptions();
    selectors.forEach((select, i) => {
      const match = campaign!.models.findIndex(model => (model.kind === 'figure') === (i !== 0));
      if (match >= 0) select.value = `pack-${match}`;
    });
    void show();
  } catch (error) {
    packStatus.textContent = error instanceof Error ? error.message : 'Could not open campaign archive.';
  } finally {
    input.value = '';
  }
});
document.querySelector('#download')!.addEventListener('click', async () => {
  try {
    const path = 'models/mini-chest.glb';
    const data = await new GLTFExporter().parseAsync(chestLook(), { binary: true }) as ArrayBuffer;
    const assets = { [path]: new Uint8Array(data) };
    const pack = writeCampaign({ title: 'Salt Vault sample', encounters: [saltVault],
      models: [{ label: 'Treasure chest', path, kind: 'prop' }], assets });
    const url = URL.createObjectURL(new Blob([new Uint8Array(pack)], { type: 'application/zip' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'salt-vault.lgcampaign';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    packStatus.textContent = error instanceof Error ? error.message : 'Could not write campaign archive.';
  }
});
fillOptions();
void show();
