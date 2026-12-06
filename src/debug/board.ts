// Three.js view of a sandbox table: tiles, terrain, figures with HTML labels,
// and flat highlight layers for previews.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildFigure, type Recipe } from '../art/kit';
import { hexKey, hexToWorld, worldToHex, type Hex } from '../hex';
import { revealed, type Condition, type Figure, type Sandbox } from './sandbox';

export const heroColors = ['#5cc0b3', '#efb860', '#8fa6ea', '#d38fc8'];
export const conditionLook: Record<Condition, { short: string; color: string; glyph: string }> = {
  poison: { short: 'Poison', color: '#76c060', glyph: 'P' },
  wound: { short: 'Wound', color: '#e0615a', glyph: 'W' },
  immobilize: { short: 'Immob.', color: '#b48a5c', glyph: 'I' },
  disarm: { short: 'Disarm', color: '#9aa3ad', glyph: 'D' },
  stun: { short: 'Stun', color: '#e8d04f', glyph: 'S' },
  muddle: { short: 'Muddle', color: '#a98ad8', glyph: 'M' },
  invisible: { short: 'Invis.', color: '#d9e6f2', glyph: 'V' },
  strengthen: { short: 'Strong', color: '#f0a050', glyph: '+' },
};
export type Layer = { hexes: Hex[]; color: string; opacity?: number; outline?: boolean };
/** Label alternatives, chosen with ?labels=: full chips, round pips, or compact tags at the base. */
export type LabelStyle = 'chips' | 'pips' | 'compact';

// Figures are kitbashed from the shared CC0 kit (src/art/kit.ts). Zoo monsters
// get their own recipes; anything else falls back on its `look`.
const groupRecipes: Record<string, Recipe> = {
  'Gravel Hound': { creature: 'hound', tint: '#a89880' },
  'Mire Crawler': { creature: 'crab', tint: '#7d9460' },
  'Lantern Wisp': { base: 'skeleton-mage', tint: '#fff0b8', glow: '#ffd27a', opacity: .75, scale: .85 },
  'Salt Ghoul': { base: 'skeleton-warrior', hold: { r: 'skeleton-axe' }, tint: '#e8e2d6' },
  'Brine Archer': { base: 'skeleton-rogue', hold: { r: 'skeleton-crossbow' }, tint: '#9cc0c8' },
};
const heroRecipes: Record<string, Recipe> = {
  rope: { base: 'rogue', gear: ['Knife', 'Rogue_Cape'], tint: '#bfe8dc' },
  scribe: { base: 'mage', gear: ['2H_Staff', 'Mage_Hat'], tint: '#f0c890' },
  monk: { base: 'barbarian', gear: ['Barbarian_Hat'], tint: '#c8c8f0' },
};
const lookRecipes: Record<string, Recipe> = {
  knight: { base: 'knight', gear: ['1H_Sword', 'Round_Shield'] }, mage: { base: 'mage', gear: ['2H_Staff'] },
  human: { base: 'kenney-character-human' }, orc: { base: 'kenney-character-orc' }, skeleton: { base: 'skeleton-minion' },
};
function recipeFor(f: Figure): Recipe {
  if (f.kind === 'summon') return { creature: 'golem', tint: '#b8a890', scale: .75 };
  return (f.group && groupRecipes[f.group]) || heroRecipes[f.id] || lookRecipes[f.look ?? ''] || lookRecipes[f.kind === 'monster' ? 'orc' : 'knight'];
}

const flatHex = new T.CircleGeometry(.93, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6);
const hexBand = new T.RingGeometry(.8, .93, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6);

function ribbon(points: { x: number; z: number }[], width: number, y: number) {
  const positions: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / length * width / 2;
    const nz = (b.x - a.x) / length * width / 2;
    positions.push(a.x + nx, y, a.z + nz, a.x - nx, y, a.z - nz, b.x + nx, y, b.z + nz,
      b.x + nx, y, b.z + nz, a.x - nx, y, a.z - nz, b.x - nx, y, b.z - nz);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  return geometry;
}

export function createBoard(stage: HTMLElement, labelStyle: LabelStyle) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  stage.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'Interactive hex board');
  const labels = document.createElement('div');
  labels.className = 'zoo-labels';
  stage.append(labels);
  const scene = new T.Scene();
  scene.background = new T.Color('#202723');
  const camera = new T.OrthographicCamera(-10, 10, 10, -10, .1, 200);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = false;
  orbit.maxPolarAngle = Math.PI * .42;
  orbit.minZoom = .4;
  orbit.maxZoom = 4;
  orbit.mouseButtons = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.PAN };
  scene.add(new T.HemisphereLight('#fff1d6', '#55685f', 2.3));
  const sun = new T.DirectionalLight('#ffdcb0', 2.6);
  sun.position.set(-8, 16, 9);
  scene.add(sun);
  const boardGroup = new T.Group();
  const layerGroup = new T.Group();
  const figureGroup = new T.Group();
  scene.add(boardGroup, layerGroup, figureGroup);
  // Paths and sight lines are flat ribbons: WebGL lines are one pixel wide.
  const line = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color: '#fff0bb', depthTest: false, side: T.DoubleSide, transparent: true, opacity: .9 }));
  line.renderOrder = 5;
  line.frustumCulled = false;
  scene.add(line);

  const mat = (color: string, extra: T.MeshStandardMaterialParameters = {}) => new T.MeshStandardMaterial({ color, roughness: .85, ...extra });
  const tileGeometry = new T.CylinderGeometry(.97, .985, .3, 6);
  const roomTints = ['#7b7f70', '#76806f', '#80796e', '#727a7c', '#7d7a66', '#757d73'];
  const roomMats = roomTints.map(c => mat(c));
  const hiddenMat = mat('#2d3430', { transparent: true, opacity: .55 });
  const terrainMats = {
    obstacle: mat('#4c4f55'), trap: mat('#c0493a'), hazardous: mat('#d36c2e', { emissive: '#5a1d05' }), difficult: mat('#8f7f4e'),
  };
  const doorMat = mat('#7a5531');
  const coinMat = mat('#e6bb3f', { metalness: .5, roughness: .4 });
  const ringGeometry = new T.TorusGeometry(.6, .06, 6, 30).rotateX(Math.PI / 2);

  let state: Sandbox | null = null;
  let gm = false;
  let selected: string | undefined;
  const figureNodes = new Map<string, { node: T.Group; label: HTMLElement; signature: string }>();
  let framedFor = '';

  function frame() {
    const box = new T.Box3().setFromObject(boardGroup);
    if (box.isEmpty()) return;
    const center = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    orbit.target.copy(center);
    camera.position.copy(center).add(new T.Vector3(0, 30, 17));
    const aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
    const half = Math.max(size.z * .58 + 1.2, (size.x / aspect) * .53 + .6);
    Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half, zoom: 1 });
    camera.updateProjectionMatrix();
    orbit.update();
  }

  function resize() {
    if (!stage.clientHeight) return;
    const aspect = stage.clientWidth / stage.clientHeight;
    const half = camera.top;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    render();
  }

  function drawTiles(s: Sandbox) {
    boardGroup.clear();
    const rooms = [...new Set(s.tiles.map(t => t.room))];
    for (const tile of s.tiles) {
      const shown = revealed(s, tile);
      if (!shown && !gm) continue;
      const { x, z } = hexToWorld(tile);
      const base = new T.Mesh(tileGeometry, shown ? roomMats[rooms.indexOf(tile.room) % roomMats.length] : hiddenMat);
      base.position.set(x, -.15, z);
      boardGroup.add(base);
      if (!shown) continue;
      if (tile.terrain === 'obstacle') {
        const rock = new T.Mesh(new T.DodecahedronGeometry(.55, 0), terrainMats.obstacle);
        rock.position.set(x, .3, z);
        rock.scale.set(1.1, .7, 1);
        boardGroup.add(rock);
      } else if (tile.terrain === 'trap') {
        for (let i = 0; i < 5; i++) {
          const spike = new T.Mesh(new T.ConeGeometry(.12, .38, 5), terrainMats.trap);
          spike.position.set(x + Math.cos(i * 1.26) * .35, .19, z + Math.sin(i * 1.26) * .35);
          boardGroup.add(spike);
        }
      } else if (tile.terrain) {
        const slab = new T.Mesh(flatHex, terrainMats[tile.terrain]);
        slab.position.set(x, .012, z);
        boardGroup.add(slab);
        if (tile.terrain === 'difficult') {
          for (let i = 0; i < 4; i++) {
            const pebble = new T.Mesh(new T.IcosahedronGeometry(.13, 0), terrainMats.obstacle);
            pebble.position.set(x + Math.cos(i * 1.7) * .4, .07, z + Math.sin(i * 1.7) * .4);
            boardGroup.add(pebble);
          }
        }
      }
      if (tile.door) {
        const door = new T.Mesh(new T.BoxGeometry(1.3, tile.door === 'closed' ? 1.1 : .12, .22), doorMat);
        door.position.set(x, tile.door === 'closed' ? .55 : .06, z);
        boardGroup.add(door);
      }
      if (tile.loot) {
        for (let i = 0; i < Math.min(3, tile.loot + 1); i++) {
          const coin = new T.Mesh(new T.CylinderGeometry(.22, .22, .06, 18), coinMat);
          coin.position.set(x + .28, .04 + i * .065, z + .22);
          boardGroup.add(coin);
        }
      }
    }
  }

  function heroIndex(s: Sandbox, f: Figure): number {
    const owner = f.kind === 'summon' && f.owner ? s.figures.find(o => o.id === f.owner) : f;
    return owner?.seat ?? 0;
  }
  function ringColor(s: Sandbox, f: Figure) {
    if (f.kind === 'monster') return f.elite ? '#e2b13a' : '#ece6d6';
    return heroColors[heroIndex(s, f) % heroColors.length];
  }

  function drawFigures(s: Sandbox) {
    const seen = new Set<string>();
    for (const f of s.figures) {
      const tile = s.tiles.find(t => t.q === f.hex.q && t.r === f.hex.r);
      const shown = f.hp > 0 && (revealed(s, tile) || gm);
      if (!shown) continue;
      seen.add(f.id);
      const look = f.look ?? (f.kind === 'monster' ? 'orc' : 'knight');
      const signature = [look, f.kind, f.elite, f.flying, ringColor(s, f), f.conditions.includes('invisible'), revealed(s, tile)].join('|');
      let entry = figureNodes.get(f.id);
      if (entry && entry.signature !== signature) {
        figureGroup.remove(entry.node);
        entry.label.remove();
        figureNodes.delete(f.id);
        entry = undefined;
      }
      if (!entry) {
        const node = new T.Group();
        const ring = new T.Mesh(ringGeometry, mat(ringColor(s, f), { emissive: f.elite ? '#4a3200' : '#000000' }));
        ring.position.y = .06;
        ring.scale.setScalar(f.kind === 'summon' ? .78 : 1);
        node.add(ring);
        if (f.elite) {
          const inner = new T.Mesh(ringGeometry, ring.material);
          inner.scale.setScalar(.82);
          inner.position.y = .06;
          node.add(inner);
        }
        const body = new T.Group();
        body.position.y = f.flying ? .45 : .08;
        node.add(body);
        if (f.flying) {
          const shadow = new T.Mesh(new T.CircleGeometry(.4, 20).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .35 }));
          shadow.position.y = .02;
          node.add(shadow);
        }
        const ghost = f.conditions.includes('invisible') || !revealed(s, tile);
        const height = f.kind === 'summon' ? 1 : f.kind === 'monster' ? 1.3 : 1.45;
        const recipe = recipeFor(f);
        void buildFigure(recipe, height).then(({ object: figure }) => {
          // Long-bodied creatures read as pillars nose-on; show their profile.
          if (recipe.creature) figure.rotation.y = Math.PI / 2;
          if (ghost) figure.traverse(o => {
            if (o instanceof T.Mesh) {
              o.material = (o.material as T.Material).clone();
              Object.assign(o.material, { transparent: true, opacity: .35, depthWrite: false });
            }
          });
          body.add(figure);
          render();
        }).catch(() => {
          body.add(new T.Mesh(new T.CylinderGeometry(.3, .4, height, 8), mat(ringColor(s, f))));
          render();
        });
        const label = document.createElement('div');
        label.className = 'zoo-label';
        labels.append(label);
        entry = { node, label, signature };
        figureGroup.add(node);
        figureNodes.set(f.id, entry);
      }
      const { x, z } = hexToWorld(f.hex);
      entry.node.position.set(x, 0, z);
      entry.node.rotation.y = f.kind === 'monster' ? Math.PI : 0;
      fillLabel(s, f, entry.label);
    }
    for (const [id, entry] of figureNodes) {
      if (seen.has(id)) continue;
      figureGroup.remove(entry.node);
      entry.label.remove();
      figureNodes.delete(id);
    }
  }

  function fillLabel(s: Sandbox, f: Figure, label: HTMLElement) {
    label.replaceChildren();
    label.dataset.figure = f.id;
    label.classList.toggle('selected', f.id === selected);
    label.classList.toggle('monster', f.kind === 'monster');
    label.classList.toggle('elite', Boolean(f.elite));
    label.classList.toggle('compact', labelStyle === 'compact');
    const head = document.createElement('div');
    head.className = 'zoo-label-head';
    const title = document.createElement('span');
    title.className = 'zoo-label-name';
    title.textContent = f.kind === 'monster' && f.standee ? `${(f.group ?? f.name).split(' ').at(-1)} ${f.standee}` : f.name.split(' ').at(-1)!;
    title.style.borderColor = ringColor(s, f);
    const hp = document.createElement('span');
    hp.className = 'zoo-label-hp';
    hp.textContent = `${f.hp}/${f.maxHp}`;
    head.append(title, hp);
    const meta: string[] = [];
    if (f.shield) meta.push(`Shield ${f.shield}`);
    if (f.retaliate) meta.push(`Ret ${f.retaliate}`);
    if (meta.length) {
      const extra = document.createElement('span');
      extra.className = 'zoo-label-defense';
      extra.textContent = meta.join(' ');
      head.append(extra);
    }
    const bar = document.createElement('div');
    bar.className = 'zoo-hpbar';
    const fill = document.createElement('i');
    fill.style.width = `${Math.min(100, 100 * f.hp / Math.max(1, f.maxHp))}%`;
    bar.append(fill);
    label.append(head, bar);
    if (f.conditions.length) {
      const row = document.createElement('div');
      row.className = `zoo-conditions ${labelStyle === 'chips' ? 'chips' : 'pips'}`;
      for (const c of f.conditions) {
        const chip = document.createElement('span');
        chip.className = 'zoo-condition';
        chip.style.setProperty('--c', conditionLook[c].color);
        chip.title = c;
        chip.textContent = labelStyle === 'chips' ? conditionLook[c].short : conditionLook[c].glyph;
        row.append(chip);
      }
      label.append(row);
    }
    label.title = `${f.name} · ${f.hp}/${f.maxHp} HP${f.conditions.length ? ' · ' + f.conditions.join(', ') : ''}`;
  }

  function placeLabels() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const placed: { x: number; y: number; h: number }[] = [];
    const entries = [...figureNodes.values()].map(entry => {
      // Compact tags sit at the front rim of the hex so the model stays visible.
      const anchor = labelStyle === 'compact' ? entry.node.position.clone().add(new T.Vector3(0, 0, .95)) : entry.node.position.clone().setY(1.75);
      const p = anchor.project(camera);
      return { entry, x: (p.x + 1) / 2 * width, y: (1 - p.y) / 2 * height };
    }).sort((a, b) => a.y - b.y);
    // Nudge labels upward when two would overlap, so a dense board stays readable.
    // Labels nearer the camera keep their spot; ones behind them move up until clear.
    entries.reverse();
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    for (const item of entries) {
      const h = item.entry.label.offsetHeight || 30;
      const w = item.entry.label.offsetWidth || 60;
      let y = item.y;
      for (let moved = true, guard = 0; moved && guard < 40; guard++) {
        moved = false;
        for (const other of boxes) {
          if (Math.abs(other.x - item.x) < (w + other.w) / 2 + 2 && y > other.y - other.h - 2 && y - h < other.y + 2) {
            y = other.y - other.h - 3;
            moved = true;
          }
        }
      }
      boxes.push({ x: item.x, y, w, h });
      placed.push({ x: item.x, y, h });
      item.entry.label.style.transform = `translate(${Math.round(item.x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    }
  }

  function render() {
    renderer.render(scene, camera);
    placeLabels();
  }
  orbit.addEventListener('change', render);
  new ResizeObserver(resize).observe(stage);

  function setLayers(layers: Layer[], path?: Hex[], segment?: { from: { x: number; z: number }; to: { x: number; z: number }; clear: boolean }) {
    layerGroup.clear();
    for (const layer of layers) {
      for (const hex of layer.hexes) {
        const { x, z } = hexToWorld(hex);
        if (layer.outline) {
          // A filled band rather than a 1px line, so outlines read at any zoom.
          const ring = new T.Mesh(hexBand, new T.MeshBasicMaterial({ color: layer.color, depthTest: false, transparent: true, opacity: .95 }));
          ring.position.set(x, .03, z);
          ring.renderOrder = 4;
          layerGroup.add(ring);
        } else {
          const fill = new T.Mesh(flatHex, new T.MeshBasicMaterial({ color: layer.color, transparent: true, opacity: layer.opacity ?? .38, depthWrite: false }));
          fill.position.set(x, .02, z);
          fill.renderOrder = 3;
          layerGroup.add(fill);
        }
      }
    }
    line.visible = Boolean(path?.length || segment);
    line.geometry.dispose();
    if (segment) {
      line.geometry = ribbon([segment.from, segment.to], .09, .35);
      (line.material as T.MeshBasicMaterial).color.set(segment.clear ? '#9cf0a0' : '#ff7f6e');
    } else {
      line.geometry = ribbon((path ?? []).map(hexToWorld), .14, .3);
      (line.material as T.MeshBasicMaterial).color.set('#fff0bb');
    }
    render();
  }

  const ray = new T.Raycaster();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  function hexAt(clientX: number, clientY: number): Hex | undefined {
    const bounds = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((clientX - bounds.left) / bounds.width * 2 - 1, 1 - (clientY - bounds.top) / bounds.height * 2), camera);
    for (const [id, entry] of figureNodes) {
      if (ray.intersectObject(entry.node, true).length) {
        const f = state?.figures.find(o => o.id === id);
        if (f) return f.hex;
      }
    }
    const point = ray.ray.intersectPlane(plane, new T.Vector3());
    if (!point) return undefined;
    const hex = worldToHex(point.x, point.z);
    return state?.tiles.some(t => t.q === hex.q && t.r === hex.r) ? hex : undefined;
  }

  function screenPoint(hex: Hex) {
    const { x, z } = hexToWorld(hex);
    const p = new T.Vector3(x, 0, z).project(camera);
    const bounds = renderer.domElement.getBoundingClientRect();
    return { x: bounds.left + (p.x + 1) * bounds.width / 2, y: bounds.top + (1 - p.y) * bounds.height / 2 };
  }

  return {
    canvas: renderer.domElement,
    labels,
    show(s: Sandbox, gmView: boolean, selectedId?: string) {
      const tilesChanged = !state || state.tiles !== s.tiles || gm !== gmView || JSON.stringify(state.tiles) !== JSON.stringify(s.tiles)
        || state.revealed.join() !== s.revealed.join();
      state = s;
      gm = gmView;
      selected = selectedId;
      if (tilesChanged) drawTiles(s);
      drawFigures(s);
      const key = s.fixture.id + s.tiles.length;
      if (framedFor !== key) { framedFor = key; frame(); }
      render();
    },
    setLayers,
    hexAt,
    screenPoint,
    rotate(by: number) {
      const offset = camera.position.clone().sub(orbit.target);
      offset.applyAxisAngle(new T.Vector3(0, 1, 0), by);
      camera.position.copy(orbit.target).add(offset);
      orbit.update();
      render();
    },
    zoom(factor: number) {
      camera.zoom = T.MathUtils.clamp(camera.zoom * factor, orbit.minZoom, orbit.maxZoom);
      camera.updateProjectionMatrix();
      render();
    },
    reset() { frame(); render(); },
    key: hexKey,
  };
}
