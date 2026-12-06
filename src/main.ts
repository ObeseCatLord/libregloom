/// <reference types="vite/client" />
import * as T from 'three';
import { hexKey, hexToWorld, room, worldToHex, type Hex } from './hex';
import './style.css';
import { invitation, joinGuest, roomCode, startHost } from './multiplayer';
import { opening, type Action, type View } from './session';
import { cards, distance, encounterOpening, names } from './encounter';
import { drawHand } from './card-hand';
import { showLog } from "./game-log";
import { loadProp } from './load-prop';
import { saltVault } from './content/pack';

const encounterMode = new URLSearchParams(location.search).has('encounter');
document.querySelector('h1')!.textContent = saltVault.room.title;
if (encounterMode) {
  document.querySelector('.help')!.textContent = 'Use your committed card halves to preview actions. Drag to orbit. Scroll to zoom.';
}

const stage = document.querySelector<HTMLDivElement>('#stage')!;
const status = document.querySelector<HTMLParagraphElement>('#selection')!;
const roster = document.querySelector<HTMLDivElement>('#figures')!;
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping;
stage.append(renderer.domElement);
renderer.domElement.setAttribute('aria-label', 'Interactive hex board');

const scene = new T.Scene();
scene.background = new T.Color('#242b27');
scene.fog = new T.FogExp2('#242b27', .021);
const camera = new T.OrthographicCamera();
const ray = new T.Raycaster();
const tablePlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
scene.add(new T.HemisphereLight('#fff1d4', '#526669', 2.1));
const sun = new T.DirectionalLight('#ffce98', 3.1);
sun.position.set(-6, 12, 5);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 10, bottom: -10, far: 32 });
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.normalBias = .035;
scene.add(sun);

function grain(color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2700; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff0e' : '#00000016';
    ctx.fillRect((i * 73 + i * i) % 128, (i * 19 + (i >> 5)) % 128, 2 + i % 5, 2);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

const material = (color: string) => new T.MeshStandardMaterial({ color, roughness: .82 });
function mesh(parent: T.Object3D, shape: T.BufferGeometry, surface: T.Material, x = 0, y = 0, z = 0) {
  const result = new T.Mesh(shape, surface);
  result.position.set(x, y, z);
  result.castShadow = result.receiveShadow = true;
  parent.add(result);
  return result;
}

const ground = mesh(scene, new T.PlaneGeometry(140, 140), material('#222924'), 0, -.68);
ground.rotation.x = -Math.PI / 2;
ground.castShadow = false;

const paving = ['#777668', '#777d70', '#919181', '#676f66', '#838779']
  .map(color => new T.MeshStandardMaterial({ map: grain(color), roughness: .93 }));
const hexShape = new T.CylinderGeometry(.973, .985, .54, 6);
const tiles = new Map<string, T.Mesh>();
for (const hex of room) {
  const { x, z } = hexToWorld(hex);
  const surface = paving[((hex.q * hex.q + 11 * hex.r + 32) % paving.length + paving.length) % paving.length];
  const tile = mesh(scene, hexShape, surface, x, -.27, z);
  tiles.set(hexKey(hex), tile);
  if (hex.r === -2 || (hex.q === -3 && hex.r >= 0)) {
    const stone = mesh(scene, new T.BoxGeometry(1.19, .42, .32), paving[3], x, .21, z - .55);
    stone.rotation.y = hex.r === -2 ? 0 : Math.PI / 3;
    mesh(scene, new T.BoxGeometry(1.15, .085, .37), paving[2], x, .445, z - .55).rotation.y = stone.rotation.y;
  }
}

const markerPoints = Array.from({ length: 7 }, (_, i) => {
  const angle = i * Math.PI / 3;
  return new T.Vector3(Math.sin(angle) * .92, .025, Math.cos(angle) * .92);
});
const marker = new T.Line(new T.BufferGeometry().setFromPoints(markerPoints), new T.LineBasicMaterial({ color: '#ffc580' }));
scene.add(marker);
marker.visible = false;
const ranges = new T.Group();
scene.add(ranges);
const moveOutline = new T.LineBasicMaterial({ color: '#9beddd' });
const targetOutline = new T.LineBasicMaterial({ color: '#ff947d' });
const previewOutline = new T.LineBasicMaterial({ color: '#fff0bb', depthTest: false });
const routeLine = new T.Line(new T.BufferGeometry(), previewOutline);
routeLine.frustumCulled = false;
routeLine.visible = false;
scene.add(routeLine);

const brass = material('#d7ad65');
const skin = material('#c99570');
const dark = material('#272c30');
const steel = material('#98a7a2');
const previewFigures = [
  { name: 'Salt Warden', color: '#54b6ab', home: opening[0], type: 'shield' },
  { name: 'Lantern Adept', color: '#edb75f', home: opening[1], type: 'staff' },
  { name: 'Vault Sentinel', color: '#bf747a', home: opening[2], type: 'spear' },
  { name: 'Ash Husk', color: '#b19bc5', home: opening[3], type: 'axe' },
];
const encounterFigures = [
  previewFigures[0], previewFigures[1],
  { name: names[2], color: '#7198d6', home: encounterOpening[2], type: 'spear' },
  previewFigures[2], previewFigures[3],
].map((figure, index) => ({ ...figure, home: encounterOpening[index] }));
const figures = (encounterMode ? encounterFigures : previewFigures).map(def => {
  const model = new T.Group();
  model.rotation.y = def.home.q < 0 ? .52 : -.6;
  scene.add(model);
  const cloth = new T.MeshStandardMaterial({ map: grain(def.color), roughness: .85 });
  mesh(model, new T.CylinderGeometry(.58, .63, .13, 24), dark, 0, .07);
  mesh(model, new T.CylinderGeometry(.54, .565, .055, 24), cloth, 0, .154);
  for (const x of [-.15, .15]) {
    mesh(model, new T.BoxGeometry(.2, .39, .26), dark, x, .39, .04);
  }
  mesh(model, new T.CylinderGeometry(.27, .39, .58, 6), cloth, 0, .77);
  mesh(model, new T.CylinderGeometry(.325, .35, .075, 8), brass, 0, .64);
  mesh(model, new T.IcosahedronGeometry(.215, 1), def.type === 'staff' ? skin : steel, 0, 1.18);
  mesh(model, new T.ConeGeometry(.246, .22, 7), cloth, 0, 1.36);
  for (const x of [-.3, .3]) mesh(model, new T.SphereGeometry(.15, 9, 6), cloth, x, .91);
  if (def.type === 'shield') {
    mesh(model, new T.CylinderGeometry(.27, .27, .085, 6), brass, -.32, .72, .23).rotation.x = Math.PI / 2;
    mesh(model, new T.BoxGeometry(.085, .62, .062), steel, .38, .84, .18).rotation.z = -.16;
  } else {
    mesh(model, new T.CylinderGeometry(.035, .046, 1.33, 8), brass, .38, .83, .18).rotation.z = -.10;
    const tip = def.type === 'staff' ? new T.IcosahedronGeometry(.13) : new T.ConeGeometry(.13, .28, def.type === 'axe' ? 4 : 6);
    mesh(model, tip, def.type === 'staff' ? cloth : steel, .45, 1.57, .18);
  }
  const button = document.createElement('button');
  button.innerHTML = `<span class="dot" style="background:${def.color}"></span>${def.name}`;
  roster.append(button);
  return { ...def, model, at: def.home, button };
});

let selected: number | undefined;
let session: ReturnType<typeof startHost> | undefined;
let sharedView: View | null = null;
type PreviewMode = 'move' | 'strike' | 'overflow';
let preview: { mode: PreviewMode; revision: number; path?: Hex[]; target?: number } | undefined;
let activeHex: Hex | undefined;
let azimuth = .22;
let elevation = .89;
let zoom = 1;

function render() {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const aspect = width / height;
  const half = Math.max(5.8, 8 / aspect) / zoom;
  renderer.setSize(width, height, false);
  Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half, near: .1, far: 90 });
  camera.position.set(22 * Math.cos(elevation) * Math.sin(azimuth), 22 * Math.sin(elevation), 22 * Math.cos(elevation) * Math.cos(azimuth));
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}

function updateSelection() {
  figures.forEach((figure, index) => {
    const { x, z } = hexToWorld(figure.at);
    figure.model.position.set(x, 0, z);
    figure.button.setAttribute('aria-pressed', String(index === selected));
  });
  marker.visible = Boolean(activeHex);
  if (activeHex) {
    const { x, z } = hexToWorld(activeHex);
    marker.position.set(x, 0, z);
    status.textContent = `(${activeHex.q}, ${activeHex.r}) · ${selected === undefined ? 'Empty' : figures[selected].name}`;
  } else {
    status.textContent = 'Choose a hex on the table.';
  }
  ranges.clear();
  const encounter = sharedView?.encounter;
  if (encounter) {
    const outline = (hex: Hex, surface: T.LineBasicMaterial) => {
      const { x, z } = hexToWorld(hex);
      const ring = new T.Line(marker.geometry, surface);
      ring.position.set(x, .02, z);
      ranges.add(ring);
    };
    if (preview?.mode === 'move') {
      for (const path of Object.values(encounter.movePaths)) outline(path.at(-1)!, moveOutline);
      if (preview.path) outline(preview.path.at(-1)!, previewOutline);
    } else if (preview) {
      for (const target of availableTargets()) outline(encounter.positions[target], targetOutline);
      if (preview.target !== undefined) outline(encounter.positions[preview.target], previewOutline);
    }
  }
  routeLine.visible = Boolean(preview?.path);
  if (preview?.path) {
    routeLine.geometry.dispose();
    routeLine.geometry = new T.BufferGeometry().setFromPoints(preview.path.map(hex => {
      const { x, z } = hexToWorld(hex);
      return new T.Vector3(x, .06, z);
    }));
  }
  render();
}

function choose(hex: Hex) {
  const occupied = figures.findIndex(figure => figure.model.visible && hexKey(figure.at) === hexKey(hex));
  if (sharedView?.encounter) {
    if (preview?.mode === 'move') {
      preview.path = sharedView.encounter.movePaths[hexKey(hex)];
      showPreview();
      return;
    }
    if (preview && availableTargets().includes(occupied)) {
      preview.target = occupied;
      showPreview();
      return;
    }
    selected = occupied < 0 ? undefined : occupied;
    activeHex = hex;
    updateSelection();
    return;
  }
  if (occupied >= 0) selected = occupied;
  else if (selected !== undefined) {
    if (session) { session.submit({ type: "move", figure: selected, hex }); return; }
    figures[selected].at = hex;
  }
  activeHex = hex;
  updateSelection();
}

figures.forEach(figure => figure.button.addEventListener('click', () => choose(figure.at)));

const canvas = renderer.domElement;
let pointer: { id: number; x: number; y: number; azimuth: number; elevation: number; dragged: boolean } | undefined;
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || pointer) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, azimuth, elevation, dragged: false };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (pointer?.id !== event.pointerId) return;
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  if (Math.hypot(dx, dy) < 5 && !pointer.dragged) return;
  pointer.dragged = true;
  azimuth = pointer.azimuth - dx * .008;
  elevation = T.MathUtils.clamp(pointer.elevation + dy * .006, .45, 1.43);
  render();
});
canvas.addEventListener('lostpointercapture', () => { pointer = undefined; });
canvas.addEventListener('pointerup', event => {
  if (pointer?.id !== event.pointerId) return;
  const dragged = pointer.dragged;
  pointer = undefined;
  if (dragged) return;
  const bounds = canvas.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2(
    (event.clientX - bounds.left) / bounds.width * 2 - 1,
    1 - (event.clientY - bounds.top) / bounds.height * 2,
  ), camera);
  if (preview && preview.mode !== 'move') {
    const targets = availableTargets().map(id => ({ id, hit: ray.intersectObject(figures[id].model, true)[0] }));
    const hit = targets.filter(entry => entry.hit).sort((a, b) => a.hit.distance - b.hit.distance)[0];
    if (hit) { choose(figures[hit.id].at); return; }
  }
  const point = ray.ray.intersectPlane(tablePlane, new T.Vector3());
  if (!point) return;
  const hex = worldToHex(point.x, point.z);
  if (tiles.has(hexKey(hex))) choose(hex);
});

function magnify(factor: number) {
  zoom = T.MathUtils.clamp(zoom * factor, .65, 2.2);
  render();
}
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  magnify(Math.exp(-event.deltaY * .001));
}, { passive: false });
function button(id: string, action: () => void) {
  document.querySelector(`#${id}`)!.addEventListener('click', action);
}
button('left', () => { azimuth -= Math.PI / 6; render(); });
button('right', () => { azimuth += Math.PI / 6; render(); });
button('in', () => magnify(1.18));
button('out', () => magnify(1 / 1.18));
button('reset', () => {
  selected = activeHex = undefined;
  azimuth = .22;
  elevation = .89;
  zoom = 1;
  if (!session) figures.forEach(figure => { figure.at = figure.home; });
  updateSelection();
});
new ResizeObserver(render).observe(stage);
updateSelection();
if (encounterMode) {
  void loadProp(import.meta.env.BASE_URL + 'models/salt-seal.gltf').then(prop => {
    prop.position.set(5.65, -.67, 1.8);
    scene.add(prop);
    stage.dataset.prop = 'loaded';
    render();
  }).catch(() => { stage.dataset.prop = 'unavailable'; });
}

// The browser smoke test projects board points through the same camera a player sees.
if (import.meta.env.DEV) {
  Object.assign(window, { boardPoint(hex: Hex) {
    const { x, z } = hexToWorld(hex);
    const projected = new T.Vector3(x, 0, z).project(camera);
    const bounds = canvas.getBoundingClientRect();
    return {
      x: bounds.left + (projected.x + 1) * bounds.width / 2,
      y: bounds.top + (1 - projected.y) * bounds.height / 2,
    };
  } });
}

const multiplayer = document.querySelector<HTMLElement>('#multiplayer')!;
const hand = document.querySelector<HTMLElement>('#hand')!;
const historyPanel = document.querySelector<HTMLDetailsElement>("#history-panel")!;
const logList = document.querySelector<HTMLOListElement>("#game-log")!;
const restoreDialog = document.querySelector<HTMLDialogElement>("#restore-dialog")!;
let restorePoint: number | undefined;
let restoreFrom: number | undefined;
restoreDialog.addEventListener("close", () => {
  if (restoreDialog.returnValue === 'restore' && restorePoint !== undefined) {
    if (sharedView?.revision === restoreFrom) session?.submit({ type: 'table-rollback', to: restorePoint });
    else note('The table advanced. Choose a restore point again.');
  }
  restorePoint = undefined;
});
function askRestore(revision: number) {
  restorePoint = revision;
  restoreFrom = sharedView?.revision;
  restoreDialog.returnValue = 'cancel';
  document.querySelector("#restore-message")!.textContent = `Return everyone to revision ${revision}. Later actions stay visible in the log.`;
  restoreDialog.showModal();
}
const route = new URLSearchParams(location.hash.slice(1));
const hosting = route.get('host');
const joining = route.get('join');
const onlineHost = hosting?.split('.').length === 4;
let hostIdentity: string | undefined;
const currentSeat = () => hosting ? 0 : Number(joining?.split('.')[1]);
const previewPanel = document.querySelector<HTMLElement>('#action-preview')!;
const previewSummary = document.querySelector<HTMLElement>('#preview-summary')!;
const previewRules = document.querySelector<HTMLElement>('#preview-rules')!;
const previewConfirm = document.querySelector<HTMLButtonElement>('#preview-confirm')!;

function availableTargets() {
  const encounter = sharedView?.encounter;
  if (!encounter || encounter.order[0] !== currentSeat()) return [];
  return preview?.mode === 'overflow' ? (encounter.effect?.targets ?? []) : encounter.targets;
}

function planningPreview(mode: PreviewMode, target?: number) {
  if (!sharedView?.encounter || sharedView.encounter.order[0] !== currentSeat()) return;
  preview = { mode, revision: sharedView.revision, target };
  showPreview();
}

function showPreview() {
  const encounter = sharedView?.encounter;
  previewPanel.hidden = !preview || !encounter;
  if (preview && encounter) {
    const plan = encounter.plan;
    const rules = plan && plan !== 'rest'
      ? preview.mode === 'move' ? cards[plan.stride].strideText
        : preview.mode === 'strike' ? cards[plan.strike].strikeText : ''
      : '';
    previewRules.hidden = !rules;
    previewRules.textContent = rules;
    previewConfirm.disabled = !preview.path && preview.target === undefined;
    if (preview.mode === 'move') {
      const end = preview.path?.at(-1);
      previewConfirm.textContent = 'Confirm move';
      const steps = (preview.path?.length ?? 1) - 1;
      previewSummary.textContent = end
        ? `Move ${steps} ${steps === 1 ? 'hex' : 'hexes'} to (${end.q}, ${end.r})`
        : 'Choose a highlighted destination.';
    } else if (preview.target === undefined) {
      previewConfirm.textContent = preview.mode === 'overflow' ? 'Confirm ruling' : 'Confirm strike';
      previewSummary.textContent = 'Choose a highlighted figure.';
    } else {
      const target = preview.target;
      const name = names[target];
      previewConfirm.textContent = preview.mode === 'overflow' ? 'Confirm ruling' : 'Confirm strike';
      previewSummary.textContent = preview.mode === 'overflow'
        ? `Assign ${encounter.effect!.amount} overflow to ${name}`
        : `Strike ${name} · ${encounter.hp[target]} HP · range ${distance(encounter.positions[currentSeat()], encounter.positions[target])}`;
    }
  }
  updateSelection();
}

function cancelPreview() {
  preview = undefined;
  showPreview();
}
document.querySelector('#preview-cancel')!.addEventListener('click', cancelPreview);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && preview && !restoreDialog.open) cancelPreview();
});
previewConfirm.addEventListener('click', () => {
  if (!preview || sharedView?.revision !== preview.revision) return;
  const destination = preview.path?.at(-1);
  const target = preview.target;
  const action: Action | undefined = preview.mode === 'move' && destination
    ? { type: 'encounter-move', hex: destination }
    : target !== undefined && availableTargets().includes(target)
      ? preview.mode === 'overflow' ? { type: 'encounter-effect', target } : { type: 'encounter-attack', target }
      : undefined;
  if (action) {
    cancelPreview();
    session?.submit(action);
  }
});
function control(label: string, action: () => void) {
  const element = document.createElement('button');
  element.textContent = label;
  element.addEventListener('click', action);
  multiplayer.append(element);
  return element;
}
function note(text: string) {
  const element = document.createElement('p');
  element.textContent = text;
  multiplayer.append(element);
}
function send(label: string, action: Action) {
  control(label, () => session?.submit(action));
}
let draftRound = 0;
let draftCards: { strike?: number; stride?: number } = {};
function showEncounter(view: View, encounter: NonNullable<View['encounter']>) {
  const seat = currentSeat();
  figures.forEach((figure, i) => {
    figure.model.visible = encounter.hp[i] > 0;
    figure.button.disabled = !figure.model.visible;
    figure.button.lastChild!.textContent = `${figure.name} · ${encounter.hp[i]} HP`;
  });
  note(`Round ${encounter.round} · Revision ${view.revision}`);
  note(encounter.last);
  if (view.canRewindEffect) send('Rewind overflow ruling', { type: 'encounter-rewind' });
  if (encounter.result) { note(encounter.result === 'victory' ? 'Victory · Vault secured' : 'Defeat · Party exhausted'); return; }
  if (encounter.plan && encounter.plan !== 'rest') {
    drawHand(hand, [encounter.plan.strike, encounter.plan.stride], encounter.plan, undefined, {
      stride: Object.keys(encounter.movePaths).length ? () => planningPreview('move') : undefined,
      strike: encounter.targets.length ? () => planningPreview('strike') : undefined,
    });
  }
  if (!encounter.order.length) {
    note(`${encounter.ready.filter(Boolean).length}/3 ready`);
    if (encounter.hp[seat] === 0) { note('Your hero is exhausted.'); return; }
    if (encounter.plan) {
      note(encounter.plan === 'rest' ? 'Rest committed.' :
        `Committed: ${cards[encounter.plan.strike].name} and ${cards[encounter.plan.stride].name}`);
      return;
    }
    if (draftRound !== encounter.round) {
      draftRound = encounter.round;
      draftCards = {};
    }
    if (encounter.hero.hand.length >= 2) {
      const commit = control('Commit two cards', () => {
        const { strike, stride } = draftCards;
        if (strike !== undefined && stride !== undefined) session?.submit({ type: 'encounter-plan', plan: { strike, stride } });
      });
      drawHand(hand, encounter.hero.hand, draftCards, () => {
        commit.disabled = draftCards.strike === undefined || draftCards.stride === undefined;
      });
    }
    if (encounter.hero.discard.length >= 2) send('Commit rest', { type: 'encounter-plan', plan: 'rest' });
    return;
  }
  note(`Turn: ${names[encounter.order[0]]}`);
  if (encounter.order.length > 1) note(`Next: ${encounter.order.slice(1).map(i => names[i]).join(', ')}`);
  if (encounter.order[0] !== seat) return;
  if (encounter.effect) {
    note(`Assign or waive ${encounter.effect.amount} overflow (draw ${encounter.effect.draw}).`);
    for (const target of encounter.effect.targets) control(`Overflow to ${names[target]}`, () => planningPreview('overflow', target));
    send('Waive overflow', { type: 'encounter-effect', target: null });
    return;
  }
  if (encounter.plan !== 'rest') {
    for (const target of encounter.targets) {
      control(`Strike ${names[target]}`, () => planningPreview('strike', target));
    }
  }
  send(encounter.plan === 'rest' ? 'Resolve rest' : 'End turn', { type: 'encounter-end' });
}
function showSession({ view, message }: { view: View | null; message?: string }) {
  sharedView = view;
  if (!view || preview?.revision !== view.revision) preview = undefined;
  previewPanel.hidden = !preview;
  historyPanel.hidden = !view?.log;
  showLog(logList, view?.log ?? [], view?.revision ?? 0, hosting ? askRestore : undefined);
  multiplayer.replaceChildren();
  hand.replaceChildren();
  if (hosting && (!onlineHost || hostIdentity)) {
    for (const seat of [1, 2] as const) {
      const link = document.createElement('a');
      link.href = '#join=' + invitation(hosting, seat, hostIdentity);
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = `Open seat ${seat + 1}`;
      multiplayer.append(link);
      if (onlineHost) control(`Copy seat ${seat + 1} invite`, () => {
        void navigator.clipboard.writeText(link.href).then(
          () => note(`Seat ${seat + 1} invite copied.`),
          () => note('Use the seat link’s context menu to copy its address.'),
        );
      });
    }
  }
  if (onlineHost && !hostIdentity) note('Preparing private seat invitations…');
  if (!view) { note(message || 'Connecting…'); return; }
  figures.forEach((figure, index) => { figure.at = view.positions[index]; });
  if (selected !== undefined) activeHex = figures[selected].at;
  updateSelection();
  if (view.encounter) {
    showEncounter(view, view.encounter);
    if (message) note(message);
    render();
    return;
  }
  note(`Revision ${view.revision} · ${view.ready.filter(Boolean).length}/3 ready`);
  if (view.ownPlan) note(`Your card: ${view.ownPlan}`);
  else if (!view.choice && !view.outcome) {
    send('Commit Guard', { type: 'plan', card: 'Guard' });
    send('Commit Advance', { type: 'plan', card: 'Advance' });
  }
  if (hosting && view.ready.every(Boolean) && !view.choice && !view.outcome) {
    send('Ask seat 2 for a target', { type: 'open', seat: 1 });
  }
  const seat = currentSeat();
  if (view.choice) {
    const { id, draw } = view.choice;
    note(`Seat ${view.choice.seat + 1} chooses · Modifier ${draw >= 0 ? '+' : ''}${draw}`);
    if (view.choice.seat === seat) {
      for (const target of [2, 3]) send(`Target ${figures[target].name}`, { type: 'resolve', choice: id, target });
    }
  }
  if (view.outcome) note(`Target: ${figures[view.outcome.target].name} · Modifier ${view.outcome.draw}`);
  if (view.rewindTo !== null) send('Rewind to target choice', { type: 'rewind', to: view.rewindTo });
  if (message) note(message);
}

if (hosting || joining) {
  showSession({ view: sharedView });
  try {
    session = hosting ? startHost(hosting, showSession, encounterMode, identity => {
      hostIdentity = identity;
      showSession({ view: sharedView });
    }) : joinGuest(joining!, showSession);
    // Closing the page releases its transport and host lock.
    window.addEventListener('pagehide', () => session?.close(), { once: true });
  } catch (error) {
    showSession({ view: null, message: error instanceof Error ? error.message : 'Could not join.' });
  }
} else if (location.protocol !== 'file:') {
  function openEncounter(online: boolean) {
    const url = new URL(location.href);
    url.searchParams.set('encounter', '1');
    url.hash = 'host=' + roomCode(online);
    location.assign(url);
  }
  control('Play The Salt Vault', () => openEncounter(false));
  control('Host an online table', () => openEncounter(true));
  control('Host a local table', () => {
    location.hash = 'host=' + roomCode();
    location.reload();
  });
}
