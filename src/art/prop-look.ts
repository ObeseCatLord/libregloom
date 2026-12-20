// Small procedural stand-ins for the tokens the table places by hand or by rule where no authored art covers the hex:
// an obstacle (a heap of boulders), a trap (a spiked iron plate), rubble, hazardous ground, a treasure chest and a heap
// of coins. All in table units (a hex is about one unit across), resting on y = 0, with no assets behind them, so they
// look the same on the plain board, on the art board and under the pointer while a token is dragged.
import * as T from 'three';
import { hexToWorld, type Hex } from '../hex';

const rockMaterial = new T.MeshStandardMaterial({ color: '#6c675f', roughness: .96, flatShading: true });
const rockMossMaterial = new T.MeshStandardMaterial({ color: '#5d6650', roughness: .98, flatShading: true });
const ironMaterial = new T.MeshStandardMaterial({ color: '#3b3e46', roughness: .55, metalness: .55 });
const spikeMaterial = new T.MeshStandardMaterial({ color: '#b9b4a8', roughness: .35, metalness: .7 });
const bloodMaterial = new T.MeshStandardMaterial({ color: '#8f2a25', roughness: .6 });
const woodMaterial = new T.MeshStandardMaterial({ color: '#7b5230', roughness: .85 });
const bandMaterial = new T.MeshStandardMaterial({ color: '#d1a23d', roughness: .35, metalness: .75 });
const coinMaterial = new T.MeshStandardMaterial({ color: '#f0c040', metalness: .85, roughness: .3, emissive: '#5a3a00', emissiveIntensity: .4 });
const hazardMaterial = new T.MeshStandardMaterial({ color: '#4a1a0a', emissive: '#ff4a10', emissiveIntensity: .8, roughness: .7 });
const hash = (h: Hex) => (h.q * 73856093) ^ (h.r * 19349663);
/** A small deterministic stream of numbers in [0, 1) for a seed, so a hex always gets the same stones. */
function stream(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const rockCache = new Map<number, T.BufferGeometry>();
/** A rough stone: an icosphere with its points pushed about, flat-shaded. */
function stoneGeometry(variant: number) {
  const key = variant % 6;
  let g = rockCache.get(key);
  if (g) return g;
  g = new T.IcosahedronGeometry(1, 1);
  const rnd = stream(key * 7919 + 13);
  const p = g.getAttribute('position');
  const moved = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!moved.has(k)) moved.set(k, .78 + rnd() * .44);
    const f = moved.get(k)!;
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  rockCache.set(key, g);
  return g;
}
function stone(variant: number, size: number, moss = false) {
  const m = new T.Mesh(stoneGeometry(variant), moss ? rockMossMaterial : rockMaterial);
  m.scale.set(size, size * .72, size * .9);
  m.position.y = size * .5;
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** A heap of boulders that fills a hex: nothing can walk through it. */
export function obstacleLook(seed: number): T.Group {
  const g = new T.Group();
  const rnd = stream(seed);
  const parts: [number, number, number][] = [[-.2, .08, .46], [.24, -.06, .38], [.02, .26, .3], [-.06, -.22, .27]];
  for (const [i, [x, z, s]] of parts.entries()) {
    const rock = stone(Math.floor(rnd() * 6) + i, s * (.9 + rnd() * .2), rnd() < .3);
    rock.position.x = x; rock.position.z = z;
    rock.rotation.y = rnd() * Math.PI * 2;
    g.add(rock);
  }
  g.name = 'obstacle-look';
  return g;
}

/** A spiked iron plate with a red ring: the trap that springs when a figure stops on it. */
export function trapLook(): T.Group {
  const g = new T.Group();
  const plate = new T.Mesh(new T.CylinderGeometry(.62, .66, .06, 6), ironMaterial);
  plate.position.y = .03; plate.rotation.y = Math.PI / 6;
  const ring = new T.Mesh(new T.CylinderGeometry(.5, .5, .07, 6), bloodMaterial);
  ring.position.y = .03; ring.rotation.y = Math.PI / 6;
  const inner = new T.Mesh(new T.CylinderGeometry(.44, .44, .08, 6), ironMaterial);
  inner.position.y = .03; inner.rotation.y = Math.PI / 6;
  g.add(plate, ring, inner);
  const spike = new T.ConeGeometry(.055, .3, 6);
  for (let i = 0; i < 7; i++) {
    const m = new T.Mesh(spike, spikeMaterial);
    const a = i === 0 ? 0 : (i - 1) * Math.PI / 3, r = i === 0 ? 0 : .27;
    m.position.set(Math.cos(a) * r, .2, Math.sin(a) * r);
    m.castShadow = true;
    g.add(m);
  }
  for (const m of [plate, ring, inner]) m.receiveShadow = true;
  g.name = 'trap-look';
  return g;
}

/** Broken stone on the floor: difficult terrain. */
export function rubbleLook(seed: number): T.Group {
  const g = new T.Group();
  const rnd = stream(seed);
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2, r = .15 + rnd() * .45;
    const s = .1 + rnd() * .12;
    const rock = stone(i + Math.floor(rnd() * 6), s);
    rock.position.set(Math.cos(a) * r, s * .35, Math.sin(a) * r);
    rock.rotation.y = rnd() * Math.PI * 2;
    g.add(rock);
  }
  g.name = 'rubble-look';
  return g;
}

/** Glowing cracked ground: hazardous terrain. */
export function hazardLook(): T.Group {
  const g = new T.Group();
  const slab = new T.Mesh(new T.CylinderGeometry(.84, .84, .035, 6), hazardMaterial);
  slab.position.y = .02; slab.rotation.y = Math.PI / 6;
  g.add(slab);
  g.name = 'hazard-look';
  return g;
}

/** A closed treasure chest with a brass band. */
export function chestLook(): T.Group {
  const g = new T.Group();
  // Faceted barrel lid, inset wood panels and two continuous brass straps.
  const profile = new T.Shape();
  profile.moveTo(-.19,0);
  profile.lineTo(.19,0);
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI * i / 6;
    profile.lineTo(.19 * Math.cos(a), .23 + .14 * Math.sin(a));
  }
  profile.closePath();
  function arch(x: number, width: number, material: T.Material, scale: number) {
    const mesh = new T.Mesh(new T.ExtrudeGeometry(profile, { depth: width, bevelEnabled: false }), material);
    mesh.rotation.y = Math.PI / 2;
    mesh.scale.set(scale, scale, 1);
    mesh.position.x = x - width / 2;
    g.add(mesh);
  }
  arch(0, .62, woodMaterial, 1);
  for (const x of [-.21, .21]) arch(x, .045, bandMaterial, 1.045);
  const seam = new T.Mesh(new T.BoxGeometry(.63,.022,.397), ironMaterial);
  seam.position.y = .226;
  const lock = new T.Mesh(new T.BoxGeometry(.085,.1,.04), bandMaterial);
  lock.position.set(0,.211,.206);
  g.add(seam, lock);
  g.rotation.y = -.22;
  g.traverse(o => { if ((o as T.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
  g.name = 'chest-look';
  return g;
}

const coinGeometry = new T.CylinderGeometry(.13, .13, .035, 18);
/** A small heap of flat coins lying on the floor, the lowest one touching it. */
export function coinsLook(): T.Group {
  const g = new T.Group();
  for (let i = 0; i < 9; i++) {
    const coin = new T.Mesh(coinGeometry, coinMaterial);
    const a = i * 2.4, r = i < 4 ? .2 : i < 8 ? .09 : 0;
    // Lying (nearly) flat with the lowest edge on y = 0: tilt a little, and rest each layer on the one under it.
    coin.position.set(Math.cos(a) * r, .0175 + Math.floor(i / 4) * .036, Math.sin(a) * r);
    coin.rotation.set(Math.sin(i) * .12, 0, Math.cos(i * 1.7) * .12);
    coin.castShadow = coin.receiveShadow = true;
    g.add(coin);
  }
  g.name = 'coins-look';
  return g;
}

/** The look of a placed token by its kind, or null for a kind that has none (a door, or an unknown prop). */
export function propLook(kind: string, hex: Hex): T.Object3D | null {
  switch (kind) {
    case 'obstacle': return obstacleLook(hash(hex));
    case 'trap': return trapLook();
    case 'difficult': return rubbleLook(hash(hex));
    case 'hazard': return hazardLook();
    case 'chest': return chestLook();
    case 'loot': return coinsLook();
    default: return null;
  }
}

/** The same look standing on a hex of the table (`lift` above the floor). */
export function placedPropLook(kind: string, hex: Hex, lift = 0): T.Object3D | null {
  const look = propLook(kind, hex);
  if (!look) return null;
  const { x, z } = hexToWorld(hex);
  look.position.set(x, lift, z);
  return look;
}
