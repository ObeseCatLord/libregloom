/// <reference types="vite/client" />
import * as T from 'three';
import { hexKey, hexToWorld, room, worldToHex, type Hex } from './hex';
import './style.css';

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
  const surface = paving[(hex.q * hex.q + 11 * hex.r + 32) % paving.length];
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

const brass = material('#d7ad65');
const skin = material('#c99570');
const dark = material('#272c30');
const steel = material('#98a7a2');
const figures = [
  { name: 'Salt Warden', color: '#54b6ab', home: { q: -2, r: 1 }, type: 'shield' },
  { name: 'Lantern Adept', color: '#edb75f', home: { q: -1, r: 2 }, type: 'staff' },
  { name: 'Vault Sentinel', color: '#bf747a', home: { q: 1, r: -1 }, type: 'spear' },
  { name: 'Ash Husk', color: '#b19bc5', home: { q: 2, r: 0 }, type: 'axe' },
].map(def => {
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
  render();
}

function choose(hex: Hex) {
  const occupied = figures.findIndex(figure => hexKey(figure.at) === hexKey(hex));
  if (occupied >= 0) selected = occupied;
  else if (selected !== undefined) figures[selected].at = hex;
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
  figures.forEach(figure => { figure.at = figure.home; });
  updateSelection();
});
new ResizeObserver(render).observe(stage);
updateSelection();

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
