// Figure visuals on the art board: the brass base and elite rim, the optional local model pack, and which model or
// standee a class gets. The pack is a trusted-but-validated local ZIP; the standee sheets are the project's own art.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { unzipSync } from 'fflate';

// ---- which art a figure gets --------------------------------------------------

/** Standee sheet key for an imported monster class, or null. Matches scenario variants of the same creature. */
export function spriteFor(classId: string): 'Cultist' | 'Night' | 'Earth' | 'Frost' | null {
  if (/ritual-cultist/.test(classId)) return 'Cultist';
  if (/^(the-)?night-demon/.test(classId)) return 'Night';
  if (/^(the-)?earth-demon/.test(classId)) return 'Earth';
  if (/^(the-)?frost-demon/.test(classId)) return 'Frost';
  return null;
}
/** Model name in the pack for a class, or null. */
export function modelFor(classId: string, kind: string): string | null {
  if (kind === 'monster') {
    if (/^bandit-scout/.test(classId)) return 'Bandit-Scout';
    if (/^bandit-archer/.test(classId)) return 'Bandit-Archer';
    if (/^living-bones/.test(classId)) return 'Living-Bones';
    return null;
  }
  if (kind !== 'hero') return null;
  return HERO_MODELS[classId] ?? null;
}
/**
 * The pack's hero models by class id (the GH2E and Jaws of the Lion ids). A class missing here keeps the stand-in figure:
 * The optional Mindthief model may be absent from older packs.
 */
export const HERO_MODELS: Record<string, string> = {
  mindthief: 'Mindthief', bruiser: 'Bruiser', cragheart: 'Cragheart', 'silent-knife': 'Silent-Knife', spellweaver: 'Spellweaver', tinkerer: 'Tinkerer',
  'two-mini': 'Wildfury', hatchet: 'Hatchet',
};
/** The preview's size for the supplied models inside the study-scale child. */
export const MODEL_SCALE = 17.2;

// ---- the model pack -----------------------------------------------------------

export interface Pack { models: Map<string, T.Object3D>; problems: string[] }
/** Reads the GLBs of a local ZIP. Bad entries are skipped and reported; nothing here throws for one bad file. */
export async function readPack(zip: Uint8Array): Promise<Pack> {
  const problems: string[] = [];
  const models = new Map<string, T.Object3D>();
  if (zip.byteLength > 32_000_000) return { models, problems: ['The ZIP is larger than 32 MB.'] };
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip, {
      filter(entry) {
        if (!/^models\/[a-z-]+\.glb$/i.test(entry.name)) return false;
        total += entry.originalSize;
        if (total > 12_000_000) throw Error('The models are larger than 12 MB.');
        return true;
      },
    });
  } catch (e) { return { models, problems: [(e as Error).message] }; }
  const loader = new GLTFLoader();
  for (const [name, buf] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).slice(0, 16)) {
    try {
      const n = new DataView(buf.buffer, buf.byteOffset).getUint32(12, true);
      const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + n)));
      if ([...(json.images ?? []), ...(json.buffers ?? [])].some((x: { uri?: string }) => x.uri)) throw Error('external files');
      const model = (await loader.parseAsync(buf.slice().buffer, '')).scene;
      models.set(name.replace(/^models\//, '').replace(/\.glb$/i, ''), model);
    } catch (e) { problems.push(`${name}: ${(e as Error).message}`); }
  }
  return { models, problems };
}

// ---- bases --------------------------------------------------------------------

function part(group: T.Object3D, geometry: T.BufferGeometry, material: T.Material, x: number, y: number, z: number) {
  const item = new T.Mesh(geometry, material);
  item.position.set(x, y, z);
  group.add(item);
  return item;
}
const metal = new T.MeshStandardMaterial({ color: 0xb48646, roughness: 0.54, metalness: 0.28 });
const iron = new T.MeshStandardMaterial({ color: 0x292631 });
const gold = new T.MeshBasicMaterial({ color: 0xffc043 });
const contactShadow = new T.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying vec2 v; void main(){gl_FragColor=vec4(.035,.017,.01,.81*pow(max(0.,1.-length(v-.5)*2.),1.6));}',
});
const ringGeo = new T.TorusGeometry(16, 1.25, 5, 32);
const plateGeo = new T.CylinderGeometry(15, 16, 2.8, 24);
const shadowGeo = new T.PlaneGeometry(42, 34);
const diskGeos = [[16, 16.5, 1.1, 0.6], [15.4, 16, 1.25, 1.7], [15, 15.6, 0.55, 2.55], [14.3, 14.3, 0.32, 2.95], [12.8, 13.6, 0.4, 2.98]].map(([r, s, h]) => new T.CylinderGeometry(r, s, h, 24));
const studGeo = new T.BoxGeometry(1.4, 1.3, 1.1);

/**
 * A figure on its brass base, in study units (the caller scales the whole thing to the table). `hero` picks the trim
 * colour; `tile` is the floor texture of the inset; `elite` adds the gold rim.
 */
export function miniature(model: T.Object3D, hero: boolean, tile?: T.Texture, elite = false) {
  const stand = new T.Group(), trim = new T.Group();
  const plain = part(stand, plateGeo, new T.MeshStandardMaterial({ color: hero ? 0x246763 : 0x4d4140 }), 0, 1.45, 0);
  plain.visible = false;
  const ring = new T.MeshStandardMaterial({ color: hero ? 0x329e9f : 0xba532b });
  const stone = new T.MeshStandardMaterial({ color: 0x908a80, roughness: 0.92, map: tile ?? null });
  const mats = [iron, ring, metal, ring, stone];
  [0.6, 1.7, 2.55, 2.95, 2.98].forEach((y, i) => part(trim, diskGeos[i], mats[i], 0, y, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    part(trim, studGeo, metal, 15.7 * Math.sin(a), 1.72, 15.7 * Math.cos(a)).rotation.y = a;
  }
  const contact = part(stand, shadowGeo, contactShadow, 0, 3.38, 0);
  contact.rotation.x = -Math.PI / 2;
  model.position.y = 3.2;
  stand.add(trim, model);
  if (elite) {
    const rim = new T.Mesh(ringGeo, gold);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 2.2;
    stand.add(rim);
  }
  return stand;
}

/** A per-instance copy of a pack model, scaled to the studies' size. */
export function instance(model: T.Object3D) {
  const copy = clone(model);
  copy.scale.setScalar(MODEL_SCALE);
  return copy;
}
/** The height of a model in study units, measured once. */
export function heightOf(model: T.Object3D) {
  const box = new T.Box3().setFromObject(model);
  return box.isEmpty() ? 40 : box.max.y * MODEL_SCALE;
}
