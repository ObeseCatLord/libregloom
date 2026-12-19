// Directional cardboard standees: a hand-registered turnaround sheet of five views (front to back, the other three
// sides mirrored) cut into one texture per view, and a card that picks the view facing the camera. Ported from the
// approved studies. The sheets are the project's own art (tracked), so they are loaded by URL.
import * as T from 'three';

interface Sheet { height: number; top: number; bottom: number; anchors: number[]; edges: number[] }
// Source windows are hand registered to the boots. Uneven gutters and broad shoulders mean equal fifths would cut off
// parts of adjacent poses. `height` is the figure's height in study units.
export const SHEETS: Record<string, Sheet> = {
  Cultist: { height: 42, top: 10, bottom: 714, anchors: [238, 660, 1057, 1496, 1938], edges: [0, 453, 880, 1270, 1700, 2172] },
  Earth: { height: 38, top: 125, bottom: 588, anchors: [226, 670, 1064, 1512, 1942], edges: [0, 467, 910, 1255, 1692, 2172] },
  Night: { height: 52, top: 0, bottom: 720, anchors: [222, 652, 1064, 1504, 1954], edges: [0, 455, 876, 1268, 1701, 2172] },
  Frost: { height: 55, top: 0, bottom: 705, anchors: [215, 650, 1072, 1512, 1957], edges: [0, 445, 883, 1260, 1715, 2172] },
};
const turn = Math.PI / 4;

export interface Turnaround { unit: string; geometry: T.PlaneGeometry; materials: T.MeshBasicMaterial[]; height: number; dispose(): void }

/** Cuts a turnaround sheet image (already decoded) into its five views. */
export function cutTurnaround(image: CanvasImageSource, unit: string): Turnaround {
  const { height, top, bottom, anchors, edges } = SHEETS[unit];
  const width = Math.max(...anchors.map((x, i) => Math.max(x - edges[i], edges[i + 1] - x))) * 2;
  const geometry = new T.PlaneGeometry((height * width) / (bottom - top), height).translate(0, height / 2, 0);
  const textures: T.CanvasTexture[] = [];
  const materials = anchors.map((x, i) => {
    const canvas = document.createElement('canvas');
    canvas.height = 140;
    const scale = canvas.height / (bottom - top);
    canvas.width = Math.round(width * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const w = edges[i + 1] - edges[i];
    ctx.drawImage(image, edges[i], top, w, bottom - top, canvas.width / 2 + (edges[i] - x) * scale, 0, w * scale, canvas.height);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    tex.magFilter = T.NearestFilter;
    tex.minFilter = T.LinearMipmapLinearFilter;
    textures.push(tex);
    return new T.MeshBasicMaterial({ map: tex, alphaTest: 0.47, side: T.DoubleSide, toneMapped: false });
  });
  return { unit, geometry, materials, height, dispose() { geometry.dispose(); for (const t of textures) t.dispose(); for (const m of materials) m.dispose(); } };
}

export interface Cutout { root: T.Group; card: T.Mesh; face(foot: T.Vector3, yaw: number, camera: T.Camera, flat?: boolean): number; materials: T.MeshBasicMaterial[] }
/**
 * One standee instance with its own view history. `face` takes the figure's foot in world space and its heading, so it
 * works however deeply the card is nested; call it after movement and camera updates and before rendering.
 */
export function cutout({ geometry, materials }: Turnaround, opacity = 1): Cutout {
  // A see-through copy owns its materials (the textures stay shared).
  const own = opacity < 1 ? materials.map(m => { const c = m.clone(); c.transparent = true; c.opacity = opacity; c.depthWrite = false; return c; }) : materials;
  const root = new T.Group();
  const card = new T.Mesh(geometry, own[0]);
  card.userData.ghosted = opacity < 1;
  root.add(card);
  let last: number | undefined, heading: number | undefined;
  const face = (foot: T.Vector3, headingYaw: number, camera: T.Camera, flat = false) => {
    const dx = camera.position.x - foot.x, dz = camera.position.z - foot.z;
    const yaw = Math.atan2(dx, dz) - headingYaw;
    const delta = Math.atan2(Math.sin(-yaw), Math.cos(-yaw));
    // A small angular dead band prevents flicker on sector boundaries.
    const change = delta - (last ?? 0) * turn;
    if (last === undefined || heading !== headingYaw || Math.abs(Math.atan2(Math.sin(change), Math.cos(change))) > turn * 0.56) last = Math.round(delta / turn);
    heading = headingYaw;
    const slot = flat ? (Math.cos(yaw) < 0 ? 4 : 0) : last;
    card.material = own[Math.abs(slot)];
    card.scale.x = slot < 0 ? -1 : 1;
    // Tilt partway toward high cameras so overhead figures stay legible; rotation is around the feet.
    const pitch = Math.atan2(camera.position.y - foot.y, Math.hypot(dx, dz));
    card.rotation.set(flat ? 0 : -pitch * 0.53, flat ? 0 : yaw, 0, 'YXZ');
    return (slot + 8) % 8;
  };
  return { root, card, face, materials: own };
}
